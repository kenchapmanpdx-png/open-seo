import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CollectedData,
  CollectorContext,
} from "@/server/features/handbook/contracts/collectors";
import { snapshot } from "@/server/features/handbook/checks/check-test-fixtures";
import { planBatches } from "@/server/features/handbook/engine/stages";
import { createSidecarCollectors } from "./sidecar-collectors";

// WO-B27-090 (run 112): one render step for 287 pages ran past the 30-min
// step limit; the timed-out body kept rendering beside its retry and the run
// failed. Render now runs in page batches, each stops starting renders at
// its time budget, and the output lists every page not rendered.

const ORIGIN = "https://example.com";
const unused = () => Promise.reject(new Error("site fetch not used"));
const ctx: CollectorContext = {
  runId: "r1",
  origin: ORIGIN,
  fetch: unused,
  fetchOffsite: unused,
  storeBody: async (kind, url) => `${kind}:${url}`,
  log: () => {},
};

const paths = Array.from({ length: 120 }, (_, i) => `/p${i}`);
const site: Partial<CollectedData> = {
  pages: { status: "ok", snapshots: paths.map((p) => snapshot(p)) },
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

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () =>
    Response.json({
      finalUrl: `${ORIGIN}/`,
      status: 200,
      html: "<html><body><p>one</p></body></html>",
      screenshotPng: null,
      consoleErrors: [],
      requests: [],
      opacityZeroWords: 0,
      firstScreenActions: [],
      timingMs: 10,
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
});

const renderOf = (unitMaxMs?: number) =>
  createSidecarCollectors({
    url: "http://sidecar",
    token: "t",
    depth: "full",
    unitMaxMs,
  })[0];

it("a page whose evidence cannot be saved fails alone and is named", async () => {
  const render = await renderOf().collect(
    {
      ...ctx,
      storeBody: async (kind, url) => {
        if (url.endsWith("/p7")) throw new Error("evidence upload failed");
        return `${kind}:${url}`;
      },
    },
    { ...site },
  );
  if (render.status !== "ok") throw new Error(render.reason);
  expect(render.pages).toHaveLength(49);
  expect(
    render.unrendered?.find((u) => u.url.endsWith("/p7"))?.reason,
  ).toContain("evidence upload failed");
});

async function runBatches(count: number, unitMaxMs?: number) {
  let render: CollectedData["render"] | undefined;
  for (let batch = 0; batch < count; batch++) {
    render = await renderOf(unitMaxMs).collect(ctx, { ...site, render });
  }
  if (render?.status !== "ok") throw new Error("render unavailable");
  return render;
}

describe("render page batches", () => {
  it("plans one render batch per 50 live pages", () => {
    expect(planBatches(site).render).toBe(3);
  });

  it("each batch renders the next pages and lists the rest", async () => {
    const first = await runBatches(1);
    expect(first.pages).toHaveLength(50);
    expect(first.unrendered).toHaveLength(70);
    const all = await runBatches(3);
    expect(new Set(all.pages.map((p) => p.url))).toEqual(
      new Set(paths.map((p) => `${ORIGIN}${p}`)),
    );
    expect(all.unrendered).toBeUndefined();
  });

  it("stops starting renders at the unit budget and states the pages left", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Every sidecar call takes one minute of clock time.
    fetchMock.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 60_000);
      return Response.json({
        finalUrl: `${ORIGIN}/`,
        status: 200,
        html: "<html><body><p>one</p></body></html>",
        screenshotPng: null,
        consoleErrors: [],
        requests: [],
        opacityZeroWords: 0,
        firstScreenActions: [],
        timingMs: 10,
      });
    });
    const result = await runBatches(3, 10 * 60_000);
    const left = result.unrendered ?? [];
    expect(result.pages.length).toBeLessThan(120);
    expect(result.pages.length + left.length).toBe(120);
    expect(new Set(left.map((u) => u.reason))).toEqual(
      new Set(["render time limit"]),
    );
  });
});
