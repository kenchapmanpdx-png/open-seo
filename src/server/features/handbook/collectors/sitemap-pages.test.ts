import { describe, expect, it } from "vitest";
import type {
  CollectedData,
  CollectorContext,
} from "@/server/features/handbook/contracts/collectors";
import { createCrawlCollectors } from "./site-crawl";
import { sitemapPageUrls } from "./sitemap-pages";

// WO-B29-003: Check a site said 477 in scope, the run page 476 (run
// hb-520f3f66): the sitemap lists the home page, which the run read as its
// seed and left out of its sitemap count. Both now count with one function.
const ORIGIN = "https://shop.test";
const ctx: CollectorContext = {
  runId: "r1",
  origin: ORIGIN,
  fetch: async (url) => {
    const finalUrl = url.endsWith("/old") ? `${ORIGIN}/new` : url;
    return {
      url,
      finalUrl,
      status: 200,
      headers: [["content-type", "text/html"]],
      body: "<html><head><title>T</title></head><body></body></html>",
      truncated: false,
      redirectChain: finalUrl === url ? [] : [{ url, status: 301 }],
      timingMs: 1,
    };
  },
  fetchOffsite: () => Promise.reject(new Error("unused")),
  storeBody: async (kind, url) => `${kind}:${url}`,
  log: () => {},
};

const locs = [
  "/",
  "/products/a",
  "/products/a",
  "/products/b/",
  "/products/b",
  "/old",
  "/files/menu.pdf",
  "/blogs/news/x",
  "/pages/about-us",
];
const collected: Partial<CollectedData> = {
  sitemap: {
    status: "ok",
    sources: [],
    urls: locs.map((p) => ({ loc: ORIGIN + p, lastmod: null, source: "f" })),
  },
};

describe("scope count before and after the run (WO-B29-003)", () => {
  it("the run counts its sitemap pages as Check a site does, home included", async () => {
    // 9 <loc>: one duplicate, one asset file → 7 pages; /blogs/ left out → 6.
    expect(sitemapPageUrls(collected)).toHaveLength(7);
    const { pages } = createCrawlCollectors({
      followLinks: false,
      maxPages: 100,
      excludePaths: ["/blogs/"],
    });
    const out = await pages.collect(ctx, collected);
    if (out.status !== "ok") throw new Error("expected pages");
    expect(out.coverage?.scope).toMatchObject({
      sitemapTotal: 7,
      sitemapInScope: 6,
      sitemapUnread: [],
    });
  });
});
