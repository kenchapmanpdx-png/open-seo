import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type {
  CollectedData,
  CollectorContext,
} from "@/server/features/handbook/contracts/collectors";
import { snapshot } from "@/server/features/handbook/checks/check-test-fixtures";
import { createSidecarCollectors } from "../collectors/sidecar-collectors";
import { collectRunStage } from "./render-pass";
import { planBatches } from "./stages";

const ORIGIN = "https://example.com";
const PAGES = 120;
const VIDEO_BYTES = 1_000_000;
const SCRIPT_BYTES = 1_000;

const site = (count: number): Partial<CollectedData> => {
  const paths = Array.from({ length: count }, (_, i) => `/p${i}`);
  return {
    pages: {
      status: "ok",
      snapshots: paths.map((p) => snapshot(p)),
      coverage: { discovered: count, read: count, capped: false },
    },
    jsonld: { status: "ok", pages: [] },
    templates: {
      status: "ok",
      templates: [
        {
          key: "/:p",
          urlPattern: "/:p",
          skeletonHash: "x",
          urls: paths.map((p) => `${ORIGIN}${p}`),
          samples: [{ url: `${ORIGIN}/p0`, rank: 1, reason: "first" }],
        },
      ],
    },
  };
};

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const answer = (url: string, bytes: number, body: string) => ({
  url,
  finalUrl: url,
  status: 200,
  headers: [
    ["content-type", "text/html"],
    ["content-length", String(bytes)],
  ] as [string, string][],
  body,
  truncated: false,
  redirectChain: [],
  timingMs: 1,
});

const renderBody = z.object({ url: z.string(), javascript: z.boolean() });

/** Every render batch in order; `linksIn` = links only the browser sees on a page. */
async function renderAll(
  start: Partial<CollectedData>,
  linksIn: (path: string) => string[],
  maxPages: number,
) {
  fetchMock.mockImplementation(async (_url, init) => {
    const body = renderBody.parse(JSON.parse(z.string().parse(init?.body)));
    const links = body.javascript ? linksIn(new URL(body.url).pathname) : [];
    return Response.json({
      finalUrl: body.url,
      status: 200,
      html: `<html><body><p>one</p>${links.map((l) => `<a href="${l}">x</a>`).join("")}</body></html>`,
      screenshotPng: null,
      consoleErrors: [],
      requests: [
        {
          url: `${ORIGIN}/hero.mp4`,
          resourceType: "media",
          status: null,
          transferBytes: null,
          aborted: "media",
        },
        {
          url: `${ORIGIN}/app.js`,
          resourceType: "script",
          status: 200,
          transferBytes: SCRIPT_BYTES,
        },
      ],
      opacityZeroWords: 0,
      firstScreenActions: [],
      timingMs: 10,
    });
  });
  const sized: string[] = [];
  const ctx: CollectorContext = {
    runId: "r1",
    origin: ORIGIN,
    fetch: async (url) =>
      answer(url, 0, "<html><body><p>shell</p></body></html>"),
    fetchOffsite: async (url) => {
      sized.push(url);
      return answer(url, VIDEO_BYTES, "");
    },
    storeBody: async (kind, url) => `${kind}:${url}`,
    log: () => {},
  };
  const collectors = createSidecarCollectors({
    url: "http://sidecar",
    token: "t",
    depth: "full",
  });
  let data = start;
  for (let batch = 0; batch < planBatches(start).render; batch++)
    data = {
      ...data,
      ...(await collectRunStage(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the fields the render stage reads
        { collectors, maxPages, excludePaths: [] } as never,
        ctx,
        "render",
        data,
        batch,
      )),
    };
  if (data.render?.status !== "ok" || data.pages?.status !== "ok")
    throw new Error("render unavailable");
  return { render: data.render, pages: data.pages, sized };
}

describe("render stage over several batches", () => {
  it("one time budget covers every pass of a batch; the next batch goes on from there", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const menu = Array.from({ length: 60 }, (_, i) => `${ORIGIN}/app-${i}`);
      const start = Date.now();
      const { render, pages } = await renderAll(
        site(PAGES),
        (path) => {
          // Each page takes a minute: 20 of them use up the unit.
          vi.setSystemTime(Date.now() + 60_000);
          return path === "/p0" ? menu : [];
        },
        500,
      );
      // 3 batches × 20 min, plus the calls already under way at each limit.
      expect(Date.now() - start).toBeLessThan(3 * 32 * 60_000);
      // Nothing is lost silently: every page is rendered or named.
      const named = new Set([
        ...render.pages.map((p) => p.url),
        ...(render.unrendered ?? []).map((u) => u.url),
      ]);
      for (const s of pages.snapshots) expect(named.has(s.url)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("counts a page's video once and asks its size once", async () => {
    const { render, sized } = await renderAll(site(PAGES), () => [], PAGES);
    const weights = new Set(render.pages.map((p) => p.js.pageWeightBytes));
    expect([...weights]).toEqual([VIDEO_BYTES + SCRIPT_BYTES]);
    expect(sized).toEqual([`${ORIGIN}/hero.mp4`]);
  });

  it("lists every page once when each batch finds a browser-only link", async () => {
    const { render } = await renderAll(
      site(PAGES),
      (path) =>
        /^\/p\d*0$/.test(path) ? [`${ORIGIN}/new${path.slice(2)}`] : [],
      500,
    );
    const urls = render.pages.map((p) => p.url);
    expect(urls).toHaveLength(PAGES + 12);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("counts a link it could not follow once, not once per batch", async () => {
    const { pages } = await renderAll(
      site(PAGES),
      (path) => (path === "/p0" ? [`${ORIGIN}/a`, `${ORIGIN}/b`] : []),
      PAGES,
    );
    expect(pages.coverage?.discovered).toBe(PAGES + 2);
  });

  it("opens every page of a site whose menu exists only in the browser", async () => {
    const menu = Array.from({ length: 130 }, (_, i) => `${ORIGIN}/app-${i}`);
    const { render, pages } = await renderAll(
      site(1),
      (path) =>
        path === "/p0" ? menu : path === "/app-129" ? [`${ORIGIN}/deep`] : [],
      500,
    );
    expect(pages.snapshots).toHaveLength(132);
    expect(new Set(render.pages.map((p) => p.url)).size).toBe(132);
    expect(render.unrendered).toBeUndefined();
  });
});
