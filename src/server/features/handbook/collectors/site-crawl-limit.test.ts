import { describe, expect, it } from "vitest";
import type {
  CollectedData,
  CollectorContext,
} from "@/server/features/handbook/contracts/collectors";
import { crawlSecondPass, createCrawlCollectors } from "./site-crawl";

// WO-B29-002: the page limit is a hard count of pages read (red case: run
// hb-520f3f66, limit 500, 505 read: 5 parameter-variant samples on top).
const ORIGIN = "https://shop.test";
const linksOf = new Map<string, string[]>();
const redirects = new Map<string, string>();
const ctx: CollectorContext = {
  runId: "r1",
  origin: ORIGIN,
  fetch: async (url) => {
    const finalUrl = redirects.get(url) ?? url;
    const links = (linksOf.get(finalUrl) ?? [])
      .map((href) => `<a href="${href}">x</a>`)
      .join("");
    return {
      url,
      finalUrl,
      status: 200,
      headers: [["content-type", "text/html"]],
      body: `<html><head><title>T</title></head><body>${links}</body></html>`,
      truncated: false,
      redirectChain: finalUrl === url ? [] : [{ url, status: 301 }],
      timingMs: 1,
    };
  },
  fetchOffsite: () => Promise.reject(new Error("unused")),
  storeBody: async (kind, url) => `${kind}:${url}`,
  log: () => {},
};

const sitemapOf = (paths: string[]): CollectedData["sitemap"] => ({
  status: "ok",
  sources: [],
  urls: paths.map((p) => ({ loc: ORIGIN + p, lastmod: null, source: "f" })),
});
const range = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${prefix}${i}`);

async function run(sitemapSize: number, limit: number) {
  const paths = range("/products/x", sitemapSize);
  // Every page links a parameter variant of its own pattern, an off-sitemap
  // page and a redirecting URL; the render pass finds more links.
  linksOf.clear();
  redirects.clear();
  for (const [i, p] of ["/", ...paths].entries()) {
    linksOf.set(ORIGIN + p, [`${p}?k${i}=1`, `/found/f${i}`, `/old/o${i}`]);
    redirects.set(`${ORIGIN}/old/o${i}`, `${ORIGIN}/new/n${i}`);
  }
  const { pages } = createCrawlCollectors({
    followLinks: true,
    maxPages: limit,
  });
  const first = await pages.collect(ctx, { sitemap: sitemapOf(paths) });
  if (first.status !== "ok") throw new Error("expected pages");
  const pass = await crawlSecondPass(
    ctx,
    { pages: first, sitemap: sitemapOf(paths) },
    [...range(`${ORIGIN}/js/j`, 5), `${ORIGIN}/products/x0?js=1`],
    limit,
  );
  return { first, read: first.snapshots.length + pass.snapshots.length, pass };
}

describe("hard page limit (WO-B29-002)", () => {
  it("pages read never exceed the limit, whatever the sitemap size", async () => {
    for (const size of [0, 1, 3, 4, 10, 30])
      for (const limit of [1, 2, 3, 5, 8, 12, 40]) {
        const { read, pass } = await run(size, limit);
        expect({ size, limit, read: Math.min(read, limit) }).toEqual({
          size,
          limit,
          read,
        });
        expect(pass.coverage.read).toBeLessThanOrEqual(limit);
      }
  });

  it("variant samples spend only the room the in-scope sitemap leaves", async () => {
    const { first } = await run(4, 5);
    expect(first.snapshots.map((s) => s.url)).toEqual([
      `${ORIGIN}/`,
      ...range(`${ORIGIN}/products/x`, 4),
    ]);
    expect(first.coverage?.capped).toBe(true);
    expect(first.coverage?.scope?.variants.sampled).toBe(0);
  });

  it("About and Contact are read within the limit before other sitemap pages", async () => {
    linksOf.clear();
    redirects.clear();
    const { pages } = createCrawlCollectors({
      followLinks: false,
      maxPages: 3,
    });
    const out = await pages.collect(ctx, {
      sitemap: sitemapOf([
        ...range("/pages/p", 6),
        "/pages/about-us",
        "/pages/contact",
      ]),
    });
    if (out.status !== "ok") throw new Error("expected pages");
    expect(out.snapshots.map((s) => s.url)).toEqual([
      `${ORIGIN}/`,
      `${ORIGIN}/pages/about-us`,
      `${ORIGIN}/pages/contact`,
    ]);
  });
});
