import { describe, expect, it, vi } from "vitest";
import type {
  CollectedData,
  CollectorContext,
} from "@/server/features/handbook/contracts/collectors";
import { snapshot } from "@/server/features/handbook/checks/check-test-fixtures";
import {
  llmsCollector,
  robotsCollector,
  sitemapCollector,
  variantsCollector,
} from "./fetch-collectors";

const ORIGIN = "https://example.com";
const pages = Array.from({ length: 250 }, (_, i) => snapshot(`/p${i}`));

async function probed(withLlmsTxt: boolean) {
  const mdFetches: string[] = [];
  const ctx: CollectorContext = {
    runId: "r1",
    origin: ORIGIN,
    fetch: async (url) => {
      if (url.endsWith(".md")) mdFetches.push(url);
      const found = url.endsWith("/llms.txt") && withLlmsTxt;
      return {
        url,
        finalUrl: url,
        status: found ? 200 : 404,
        headers: [["content-type", "text/plain"]],
        body: found ? "# Example" : "",
        truncated: false,
        redirectChain: [],
        timingMs: 1,
      };
    },
    fetchOffsite: () => Promise.reject(new Error("unused")),
    storeBody: async (kind, url) => `${kind}:${url}`,
    log: () => {},
  };
  await llmsCollector.collect(ctx, {
    pages: { status: "ok", snapshots: pages },
  });
  return mdFetches.length;
}

describe("llms collector .md mirrors", () => {
  it("probes every page's mirror up to 200 once llms.txt exists, else the first 5", async () => {
    expect(await probed(true)).toBe(200);
    expect(await probed(false)).toBe(5);
  });
});

describe("sitemap collector", () => {
  it("retries a 5xx sitemap once and records the second answer", async () => {
    vi.useFakeTimers();
    const statuses = [503, 200];
    const ctx: CollectorContext = {
      runId: "r1",
      origin: ORIGIN,
      fetch: async (url) => ({
        url,
        finalUrl: url,
        status: statuses.shift() ?? 404,
        headers: [["content-type", "application/xml"]],
        body: `<urlset><url><loc>${ORIGIN}/a</loc></url></urlset>`,
        truncated: false,
        redirectChain: [],
        timingMs: 1,
      }),
      fetchOffsite: () => Promise.reject(new Error("unused")),
      storeBody: async (kind, url) => `${kind}:${url}`,
      log: () => {},
    };
    const pending = sitemapCollector.collect(ctx, {});
    await vi.runAllTimersAsync();
    const data = await pending;
    vi.useRealTimers();
    expect(data.status).toBe("ok");
    if (data.status !== "ok") return;
    expect(data.sources.map((s) => s.status)).toEqual([200]);
    expect(data.urls.map((u) => u.loc)).toEqual([`${ORIGIN}/a`]);
  });
});

describe("sitemap collector byte cap (WO-B28-002 #8)", () => {
  it("reads the <loc> values of a sitemap cut at the byte cap instead of marking it unreadable", async () => {
    const ctx: CollectorContext = {
      runId: "r1",
      origin: ORIGIN,
      fetch: async (url) => ({
        url,
        finalUrl: url,
        status: 200,
        headers: [["content-length", "3000000"]],
        body: `<urlset><url><loc>${ORIGIN}/a?x=1&amp;y=2</loc></url><url><loc>${ORIGIN}/b</loc></url><url><lo`,
        truncated: true,
        redirectChain: [],
        timingMs: 1,
      }),
      fetchOffsite: () => Promise.reject(new Error("unused")),
      storeBody: async (kind, url) => `${kind}:${url}`,
      log: () => {},
    };
    const data = await sitemapCollector.collect(ctx, {});
    if (data.status !== "ok") throw new Error(data.reason);
    expect(data.urls.map((u) => u.loc)).toEqual([
      `${ORIGIN}/a?x=1&y=2`,
      `${ORIGIN}/b`,
    ]);
    expect(data.sources[0]).toMatchObject({
      kind: "urlset",
      errors: [],
      bytes: 3_000_000,
      urlCount: 2,
      truncated: true,
    });
  });
});

describe("robots collector", () => {
  // bluetreefunding.com b21r100: the apex robots.txt timed out, the www
  // sibling answered 301, and "no Sitemap: line" was reported (WO-B21-006).
  function ctxWith(apexFails: number): CollectorContext {
    return {
      runId: "r1",
      origin: ORIGIN,
      fetch: async (url) => {
        const www = url.startsWith("https://www.");
        if (!www && apexFails-- > 0) throw new Error("TimeoutError");
        return {
          url,
          finalUrl: url,
          status: www ? 301 : 200,
          headers: [["content-type", "text/plain"]],
          body: www ? "" : "User-agent: *\nSitemap: https://example.com/s.xml",
          truncated: false,
          redirectChain: [],
          timingMs: 1,
        };
      },
      fetchOffsite: () => Promise.reject(new Error("unused")),
      storeBody: async (kind, url) => `${kind}:${url}`,
      log: () => {},
    };
  }

  async function collect(apexFails: number) {
    vi.useFakeTimers();
    const pending = robotsCollector.collect(ctxWith(apexFails), {});
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    return pending;
  }

  it("retries a failed origin robots.txt once and keeps its Sitemap: line", async () => {
    const data = await collect(1);
    expect(data.status).toBe("ok");
    if (data.status !== "ok") return;
    expect(data.hosts.flatMap((h) => h.sitemaps)).toEqual([
      "https://example.com/s.xml",
    ]);
  });

  it("is unavailable when the origin robots.txt never answers, even if the sibling does", async () => {
    const data = await collect(2);
    expect(data.status).toBe("unavailable");
  });
});

// WO-B30-003: apexhm.com `/funnels/zz-not-real` answered 200 while the root
// unknown path answered 404.
describe("variants collector section probes", () => {
  it("probes one unknown path under each section of ≥ 2 pages, 10 at most, largest first", async () => {
    const sections = Array.from({ length: 12 }, (_, i) =>
      Array.from({ length: i < 11 ? 2 + i : 1 }, (__, j) =>
        snapshot(`/s${i}/p${j}`),
      ),
    ).flat();
    const fetched: string[] = [];
    const ctx: CollectorContext = {
      runId: "r1",
      origin: ORIGIN,
      fetch: async (url) => {
        fetched.push(url);
        return {
          url,
          finalUrl: url,
          status: 404,
          headers: [],
          body: "",
          truncated: false,
          redirectChain: [],
          timingMs: 1,
        };
      },
      fetchOffsite: () => Promise.reject(new Error("unused")),
      storeBody: async (kind, url) => `${kind}:${url}`,
      log: () => {},
    };
    const result = await variantsCollector.collect(ctx, {
      pages: { status: "ok", snapshots: [snapshot("/about"), ...sections] },
    });
    if (result.status !== "ok") throw new Error("not ok");
    const unknown = result.probes
      .filter((p) => p.kind === "unknown-path")
      .map((p) => new URL(p.url).pathname.split("/").slice(0, -1).join("/"));
    // Root probe first, then s10 (12 pages) down to s1 (3 pages); s0 has 2
    // pages but is the 11th section; s11 has one page.
    expect(unknown).toEqual([
      "",
      ...Array.from({ length: 10 }, (_, i) => `/s${10 - i}`),
    ]);
  });
});

// WO-B31-013: apexhm.com served more links to a smartphone, Vary: Accept-Encoding only.
describe("variants device probe (SUPP-33)", () => {
  it("fetches / as desktop and smartphone with a unique query and counts same-host links", async () => {
    const calls: Array<{ url: string; ua?: string }> = [];
    const ctx: CollectorContext = {
      runId: "abcd1234-xyz",
      origin: ORIGIN,
      fetch: async (url, init) => {
        calls.push({ url, ua: init?.userAgent });
        const mobile = /Mobile/.test(init?.userAgent ?? "");
        const body = url.includes("hb-device")
          ? `<a href="/a">a</a>${mobile ? '<a href="/b">b</a>' : ""}<a href="https://other.test/x">x</a>`
          : "";
        return {
          url,
          finalUrl: url,
          status: url.includes("hb-device") ? 200 : 404,
          headers: [["vary", "Accept-Encoding"]],
          body,
          truncated: false,
          redirectChain: [],
          timingMs: 1,
        };
      },
      fetchOffsite: () => Promise.reject(new Error("unused")),
      storeBody: async (kind, url) => `${kind}:${url}`,
      log: () => {},
    };
    const result = await variantsCollector.collect(ctx, {
      pages: { status: "ok", snapshots: [] },
    });
    if (result.status !== "ok") throw new Error("not ok");
    expect(result.device).toEqual([
      {
        url: `${ORIGIN}/`,
        vary: "Accept-Encoding",
        desktopLinks: 1,
        mobileLinks: 2,
        differing: [`${ORIGIN}/b`],
      },
    ]);
    expect(
      calls.filter((c) => c.url.includes("hb-device")).map((c) => c.url),
    ).toEqual([
      `${ORIGIN}/?hb-device=abcd1234-d`,
      `${ORIGIN}/?hb-device=abcd1234-m`,
    ]);
  });
});

// apexhm.com (B31 WO-001): robots.txt names /wp-sitemap.xml (404) while the
// SEO plugin serves /sitemap_index.xml; 25 pages listed only there were
// never read and "No XML sitemap" was reported.
const robots = (sitemaps: string[]): Partial<CollectedData> => ({
  robots: {
    status: "ok",
    hosts: [
      {
        host: "example.com",
        status: 200,
        storageKey: null,
        groups: [],
        sitemaps,
        parseWarnings: [],
      },
    ],
    decisions: [],
  },
});

const ctxServing = (bodies: Record<string, string>): CollectorContext => ({
  runId: "r1",
  origin: ORIGIN,
  fetch: async (url) => {
    const body = bodies[new URL(url).pathname];
    return {
      url,
      finalUrl: url,
      status: body ? 200 : 404,
      headers: [],
      body: body ?? "",
      truncated: false,
      redirectChain: [],
      timingMs: 1,
    };
  },
  fetchOffsite: () => Promise.reject(new Error("unused")),
  storeBody: async (kind, url) => `${kind}:${url}`,
  log: () => {},
});

describe("sitemap collector fallback locations", () => {
  it("reads /sitemap_index.xml when the declared sitemap is a 404", async () => {
    const data = await sitemapCollector.collect(
      ctxServing({
        "/sitemap_index.xml": `<sitemapindex><sitemap><loc>${ORIGIN}/page-sitemap.xml</loc></sitemap></sitemapindex>`,
        "/page-sitemap.xml": `<urlset><url><loc>${ORIGIN}/a</loc></url></urlset>`,
      }),
      robots([`${ORIGIN}/wp-sitemap.xml`]),
    );
    if (data.status !== "ok") throw new Error(data.reason);
    expect(data.urls.map((u) => u.loc)).toEqual([`${ORIGIN}/a`]);
    expect(data.sources.map((s) => [s.url, s.status])).toEqual([
      [`${ORIGIN}/wp-sitemap.xml`, 404],
      [`${ORIGIN}/sitemap_index.xml`, 200],
      [`${ORIGIN}/page-sitemap.xml`, 200],
    ]);
  });

  it("lists every location tried when none has a sitemap", async () => {
    const data = await sitemapCollector.collect(ctxServing({}), robots([]));
    if (data.status !== "ok") throw new Error(data.reason);
    expect(data.urls).toEqual([]);
    expect(data.sources.map((s) => s.url)).toEqual([
      `${ORIGIN}/sitemap.xml`,
      `${ORIGIN}/sitemap_index.xml`,
      `${ORIGIN}/wp-sitemap.xml`,
    ]);
  });
});
