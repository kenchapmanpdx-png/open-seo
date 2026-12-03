import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sort } from "remeda";
import { describe, expect, it } from "vitest";
import { context, ORIGIN, snapshot } from "./check-test-fixtures";
import { urlInventoryCheck } from "./url-inventory";

describe("crawl.url-inventory", () => {
  it("an unreadable child sitemap beside a valid one opens P3-12; an off-host child (status 0) does not (WO-B28-002 #4)", async () => {
    const source = (
      path: string,
      status: number,
      kind: "index" | "urlset" | "invalid",
      errors: string[] = [],
    ) => ({ url: `${ORIGIN}${path}`, status, kind, storageKey: null, errors });
    const result = await urlInventoryCheck.run(
      context({
        sitemap: {
          status: "ok",
          sources: [
            source("/sitemap_index.xml", 200, "index"),
            source("/pages.xml", 200, "urlset"),
            source("/posts.xml", 200, "invalid", ["XML parse error: bad"]),
            source("/gone.xml", 404, "invalid", ["HTTP 404"]),
            source("/cdn.xml", 0, "invalid", ["fetch failed or out of scope"]),
          ],
          urls: [
            { loc: `${ORIGIN}/`, lastmod: null, source: `${ORIGIN}/pages.xml` },
          ],
        },
        pages: { status: "ok", snapshots: [snapshot("/")] },
      }),
    );
    const finding = result.findings.find(
      (f) => f.title === "Sitemap files that cannot be read",
    );
    expect(finding?.urls).toEqual([
      `${ORIGIN}/posts.xml`,
      `${ORIGIN}/gone.xml`,
    ]);
    expect(finding?.detail).toContain("XML parse error");
  });

  it("reconciles sitemap, canonicals and internal links", async () => {
    const locs = ["/", "/a", "/orphan", "/dup"];
    const result = await urlInventoryCheck.run(
      context({
        sitemap: {
          status: "ok",
          sources: [
            {
              url: `${ORIGIN}/sitemap.xml`,
              status: 200,
              kind: "urlset",
              storageKey: null,
              errors: [],
            },
          ],
          urls: locs.map((p) => ({
            loc: new URL(p, ORIGIN).href,
            lastmod: null,
            source: `${ORIGIN}/sitemap.xml`,
          })),
        },
        pages: {
          status: "ok",
          snapshots: [
            snapshot("/", { links: ["/a", "/dup", "/b"] }),
            snapshot("/a", { links: ["/"] }),
            snapshot("/orphan"),
            snapshot("/dup", { canonical: "/a" }),
            snapshot("/b"),
          ],
        },
      }),
    );
    const byTitle = Object.fromEntries(
      result.findings.map((f) => [f.title, f.urls]),
    );
    expect(byTitle).toEqual({
      "Sitemap <loc> canonicalises to another URL": [`${ORIGIN}/dup`],
      "Sitemap URLs without an internal link (orphans)": [`${ORIGIN}/orphan`],
      "Sitemap URLs with only one internal link": [`${ORIGIN}/a`],
      "Indexable pages missing from the sitemap": [`${ORIGIN}/b`],
      // WO-B20-014 (c): pages outside the sitemap get the one-inlink rule too.
      "Pages with only one internal link": [`${ORIGIN}/b`],
    });
  });

  it("field round 3 (antiquecandleco.com): escape case, non-HTML entries, 'old' in a slug and /cart are not sitemap findings", async () => {
    const locs = [
      "/",
      "/products/sweet%C2%AE-candle",
      "/agents.md",
      "/products/old-vintage-blue-jar",
    ];
    const result = await urlInventoryCheck.run(
      context({
        sitemap: {
          status: "ok",
          sources: [
            {
              url: `${ORIGIN}/sitemap.xml`,
              status: 200,
              kind: "urlset",
              storageKey: null,
              errors: [],
            },
          ],
          urls: locs.map((p) => ({
            loc: new URL(p, ORIGIN).href,
            lastmod: null,
            source: `${ORIGIN}/sitemap.xml`,
          })),
        },
        pages: {
          status: "ok",
          snapshots: [
            snapshot("/", {
              links: [
                "/products/sweet%C2%AE-candle",
                "/products/old-vintage-blue-jar",
                "/cart",
              ],
            }),
            snapshot("/products/sweet%C2%AE-candle", {
              canonical: "/products/sweet%c2%ae-candle",
              links: ["/"],
            }),
            { ...snapshot("/agents.md"), contentType: "text/markdown" },
            snapshot("/products/old-vintage-blue-jar", { links: ["/"] }),
            snapshot("/cart", { links: ["/"] }),
          ],
        },
      }),
    );
    const titles = result.findings.map(
      (f) => `${f.title}: ${f.urls.join(" ")}`,
    );
    expect(titles.filter((t) => !t.includes("only one internal link"))).toEqual(
      [],
    );
  });

  const noSitemapRun = (robotsStatus: number) =>
    urlInventoryCheck.run(
      context({
        sitemap: {
          status: "ok",
          sources: [
            {
              url: `${ORIGIN}/sitemap.xml`,
              status: 404,
              kind: "invalid",
              storageKey: null,
              errors: [],
            },
          ],
          urls: [],
        },
        robots: {
          status: "ok",
          hosts: [
            {
              host: "example.com",
              status: robotsStatus,
              storageKey: null,
              groups: [],
              sitemaps: [],
              parseWarnings: [],
            },
          ],
          decisions: [],
        },
        pages: {
          status: "ok",
          snapshots: [
            snapshot("/", { links: ["/a", "/b"] }),
            snapshot("/a", { links: ["/b"] }),
            snapshot("/b", { links: ["/"] }),
          ],
        },
      }),
    );

  it("reports a missing sitemap and falls back to the crawl link graph (WO-B19-013)", async () => {
    const result = await noSitemapRun(200);
    const byTitle = Object.fromEntries(
      result.findings.map((f) => [f.title, f.urls]),
    );
    expect(byTitle).toEqual({
      "No XML sitemap": [`${ORIGIN}/sitemap.xml`],
      "robots.txt has no Sitemap: line": [`${ORIGIN}/robots.txt`],
      "Pages with only one internal link": [`${ORIGIN}/a`],
    });
    expect(result.findings[0].detail).toContain("/sitemap.xml — HTTP 404");
  });

  it("leaves a missing robots.txt to P3-15, not 'no Sitemap: line' (WO-B20-011)", async () => {
    const result = await noSitemapRun(404);
    expect(result.findings.map((f) => f.itemIds[0])).not.toContain("P3-19");
  });
});

// apexhm.com (B31 WO-001): robots.txt names a 404; the sitemap lives elsewhere.
describe("crawl.url-inventory declared sitemap is dead, another location works", () => {
  it("reports the dead Sitemap: line with the working URL in the fix, and no 'No XML sitemap'", async () => {
    const result = await urlInventoryCheck.run(
      context({
        sitemap: {
          status: "ok",
          sources: [
            {
              url: `${ORIGIN}/wp-sitemap.xml`,
              status: 404,
              kind: "invalid",
              storageKey: null,
              errors: ["HTTP 404"],
            },
            {
              url: `${ORIGIN}/sitemap_index.xml`,
              status: 200,
              kind: "index",
              storageKey: null,
              errors: [],
            },
            {
              url: `${ORIGIN}/page-sitemap.xml`,
              status: 200,
              kind: "urlset",
              storageKey: null,
              errors: [],
            },
          ],
          urls: [
            {
              loc: `${ORIGIN}/`,
              lastmod: null,
              source: `${ORIGIN}/page-sitemap.xml`,
            },
          ],
        },
        robots: {
          status: "ok",
          hosts: [
            {
              host: "example.com",
              status: 200,
              storageKey: null,
              groups: [],
              sitemaps: [`${ORIGIN}/wp-sitemap.xml`],
              parseWarnings: [],
            },
          ],
          decisions: [],
        },
        pages: { status: "ok", snapshots: [snapshot("/")] },
      }),
    );
    expect(result.findings.map((f) => [f.title, f.fix])).toEqual([
      [
        "robots.txt Sitemap: line does not resolve",
        `Point the \`Sitemap:\` line in robots.txt at ${ORIGIN}/sitemap_index.xml (the sitemap found on this site).`,
      ],
    ]);
  });
});

// WO-B21-003: aweandorderorganizing.com (https) lists its pages as http://
// in the sitemap. One defect (wrong scheme) read as "redirects" + "missing".
const http = (path: string) => `http://example.com${path}`;

describe("crawl.url-inventory sitemap scheme", () => {
  const run = (locs: string[], snapshots: ReturnType<typeof snapshot>[]) =>
    urlInventoryCheck.run(
      context({
        sitemap: {
          status: "ok",
          sources: [
            {
              url: `${ORIGIN}/sitemap.xml`,
              status: 200,
              kind: "urlset",
              storageKey: null,
              errors: [],
            },
          ],
          urls: locs.map((loc) => ({
            loc,
            lastmod: null,
            source: `${ORIGIN}/sitemap.xml`,
          })),
        },
        pages: { status: "ok", snapshots },
      }),
    );
  // The crawler fetched each http <loc> (301 → https) and the https pages.
  const redirect = (path: string) => ({
    ...snapshot(path),
    url: http(path),
    status: 301,
  });
  const site = [
    snapshot("/", { links: ["/a", "/b", "/a", "/c"] }),
    snapshot("/a", { links: ["/", "/b", "/c"] }),
    snapshot("/b", { links: ["/", "/a", "/c"] }),
    snapshot("/c", { links: ["/", "/a"] }),
  ];

  it("reports http <loc> on an https site once, under P3-19", async () => {
    const locs = ["/", "/a", "/b"].map(http);
    const result = await run(locs, [
      ...site,
      ...["/", "/a", "/b"].map(redirect),
    ]);
    expect(
      result.findings.map((f) => [f.itemIds[0], f.severity, f.title]),
    ).toEqual([
      ["P3-12", "S3", "Indexable pages missing from the sitemap"],
      ["P3-19", "S3", "Sitemap <loc> scheme differs from the canonical scheme"],
    ]);
    expect(result.findings[0]?.urls).toEqual([`${ORIGIN}/c`]);
    expect(result.findings[1]?.detail).toContain(http("/b"));
  });

  it("still reports a <loc> that really fails, and an off-host <loc>", async () => {
    const result = await run(
      [
        `${ORIGIN}/`,
        `${ORIGIN}/a`,
        `${ORIGIN}/gone`,
        "https://www.example.com/b",
        `${ORIGIN}/c`,
        `${ORIGIN}/b`,
      ],
      [...site, snapshot("/gone", { status: 404 })],
    );
    expect(
      sort(
        result.findings.map((f) => f.title),
        (a, b) => a.localeCompare(b),
      ),
    ).toEqual([
      "Sitemap <loc> host differs from the canonical host",
      "Sitemap lists URLs that redirect or do not return 200",
    ]);
  });
});

// WO-B21-003 guard: a sitemap `<loc>` is matched to crawled pages with
// `sitemapKey` (scheme folded) everywhere in checks/, never `normalizeUrl`.
describe("sitemap <loc> comparisons", () => {
  it("use sitemapKey", () => {
    const dir = import.meta.dirname;
    const offenders = readdirSync(dir)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .filter((f) =>
        /normalizeUrl\(\w+\.loc\)/.test(readFileSync(join(dir, f), "utf8")),
      );
    expect(offenders).toEqual([]);
  });
});

describe("crawl.url-inventory sitemap limits (WO-B28-002 #8)", () => {
  it("opens P3-12 for a file over 50 MB or 50,000 URLs; a file cut at the app's byte cap alone does not", async () => {
    const source = (path: string, bytes: number, urlCount: number) => ({
      url: `${ORIGIN}${path}`,
      status: 200,
      kind: "urlset" as const,
      storageKey: null,
      errors: [],
      bytes,
      urlCount,
    });
    const result = await urlInventoryCheck.run(
      context({
        sitemap: {
          status: "ok",
          sources: [
            source("/big.xml", 60 * 1024 * 1024, 10),
            source("/many.xml", 1000, 50_001),
            {
              ...source("/cut.xml", 3_000_000, 20_000),
              truncated: true as const,
            },
          ],
          urls: [
            { loc: `${ORIGIN}/`, lastmod: null, source: `${ORIGIN}/cut.xml` },
          ],
        },
        pages: { status: "ok", snapshots: [snapshot("/")] },
      }),
    );
    const finding = result.findings.find(
      (f) => f.title === "Sitemap files that cannot be read",
    );
    expect(finding?.urls).toEqual([`${ORIGIN}/big.xml`, `${ORIGIN}/many.xml`]);
    expect(finding?.detail).toContain("60 MB (limit 50 MB uncompressed)");
    expect(finding?.detail).toContain("50001 URLs (limit 50,000 per file)");
  });
});
