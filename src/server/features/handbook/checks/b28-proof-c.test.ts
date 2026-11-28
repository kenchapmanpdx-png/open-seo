import { describe, expect, it } from "vitest";
import type { CheckResult } from "@/server/features/handbook/contracts/check";
import type {
  PageSnapshot,
  SitemapData,
  VariantsData,
} from "@/server/features/handbook/contracts/collectors";
import { mainTextFacts } from "@/server/features/handbook/engine/minhash";
import { canonicalFormCheck } from "./canonical-form";
import { context, ORIGIN, snapshot, statusOf } from "./check-test-fixtures";
import { duplicatesCheck } from "./duplicates";
import { headTagsCheck } from "./head-tags";
import { hreflangCheck } from "./hreflang";
import { redirectedLinksCheck } from "./redirected-links";
import { resourceStatusCheck } from "./resource-status";
import { urlInventoryCheck } from "./url-inventory";
import { urlVariantsCheck } from "./url-variants";

/**
 * WO-B28-001 proof rows for AHREFS_MAP `ids(...)` entries that had no test
 * at the check's entry point. One `it` per Ahrefs issue name.
 */

const url = (path: string) => new URL(path, ORIGIN).href;

const moved = (
  path: string,
  to: string,
  status = 200,
  hops: number[] = [301],
): PageSnapshot => ({
  ...snapshot(path, { status }),
  finalUrl: url(to),
  redirectChain: hops.map((s) => ({ url: url(path), status: s })),
});

const titles = (result: CheckResult) =>
  Object.fromEntries(result.findings.map((f) => [f.title, f.urls]));

// ---------- url-inventory (P3-12) ----------

const sitemap = (paths: string[]): SitemapData => ({
  sources: [
    {
      url: url("/sitemap.xml"),
      status: 200,
      kind: "urlset",
      storageKey: null,
      errors: [],
    },
  ],
  urls: paths.map((p) => ({
    loc: url(p),
    lastmod: null,
    source: url("/sitemap.xml"),
  })),
});

const inventory = (locs: string[], snapshots: PageSnapshot[]) =>
  urlInventoryCheck.run(
    context({
      sitemap: { status: "ok", ...sitemap(locs) },
      pages: { status: "ok", snapshots },
    }),
  );

const STATUS_IN_SITEMAP =
  "Sitemap lists URLs that redirect or do not return 200";

describe("AHREFS_MAP proofs: crawl.url-inventory", () => {
  it("A: Noindex page in sitemap", async () => {
    const result = await inventory(
      ["/a"],
      [
        snapshot("/", { links: ["/a"] }),
        snapshot("/a", { robotsMeta: "noindex" }),
      ],
    );
    expect(titles(result)["Sitemap lists noindex URLs"]).toEqual([url("/a")]);
  });

  it("A: 3xx redirect in sitemap", async () => {
    const result = await inventory(
      ["/old"],
      [snapshot("/", { links: ["/new"] }), moved("/old", "/new")],
    );
    expect(titles(result)[STATUS_IN_SITEMAP]).toEqual([url("/old")]);
  });

  it("A: 4xx page in sitemap", async () => {
    const result = await inventory(
      ["/gone"],
      [snapshot("/"), snapshot("/gone", { status: 404 })],
    );
    expect(titles(result)[STATUS_IN_SITEMAP]).toEqual([url("/gone")]);
  });

  it("A: Orphan page", async () => {
    const result = await inventory(
      ["/lonely"],
      [snapshot("/"), snapshot("/lonely")],
    );
    expect(
      titles(result)["Sitemap URLs without an internal link (orphans)"],
    ).toEqual([url("/lonely")]);
  });

  it("A: Non-canonical page in sitemap", async () => {
    const result = await inventory(
      ["/a"],
      [
        snapshot("/", { links: ["/a", "/b"] }),
        snapshot("/a", { canonical: "/b" }),
        snapshot("/b"),
      ],
    );
    expect(
      titles(result)["Sitemap <loc> canonicalises to another URL"],
    ).toEqual([url("/a")]);
  });

  it("A: 403 page in sitemap", async () => {
    const result = await inventory(
      ["/private"],
      [snapshot("/"), snapshot("/private", { status: 403 })],
    );
    expect(titles(result)[STATUS_IN_SITEMAP]).toEqual([url("/private")]);
  });

  it("A: 5xx page in sitemap", async () => {
    const result = await inventory(
      ["/broken"],
      [snapshot("/"), snapshot("/broken", { status: 500 })],
    );
    expect(titles(result)[STATUS_IN_SITEMAP]).toEqual([url("/broken")]);
  });

  it("A: Format of the following Sitemaps is invalid", async () => {
    const result = await urlInventoryCheck.run(
      context({
        sitemap: {
          status: "ok",
          sources: [
            {
              url: url("/sitemap.xml"),
              status: 200,
              kind: "invalid",
              storageKey: null,
              errors: ["not XML"],
            },
          ],
          urls: [],
        },
        pages: { status: "ok", snapshots: [snapshot("/")] },
      }),
    );
    const finding = result.findings.find((f) => f.title === "No XML sitemap");
    expect(finding?.detail).toContain("/sitemap.xml — HTTP 200 (no <urlset>)");
  });

  // Partial: only a sitemap <loc>; canonical-form (P3-04) treats an https
  // page canonical to its own http:// URL as a canonicalised duplicate (GAP).
  it("A: Canonical from HTTPS to HTTP", async () => {
    const result = await inventory(
      ["/a"],
      [
        snapshot("/", { links: ["/a"] }),
        snapshot("/a", { canonical: "http://example.com/a" }),
      ],
    );
    expect(
      titles(result)["Sitemap <loc> canonicalises to another URL"],
    ).toEqual([url("/a")]);
  });

  it("A: Canonical URL has no incoming internal links", async () => {
    // /dup names /a as canonical; nothing links to /a.
    const result = await inventory(
      ["/a"],
      [
        snapshot("/", { links: ["/dup"] }),
        snapshot("/a"),
        snapshot("/dup", { canonical: "/a" }),
      ],
    );
    expect(
      titles(result)["Sitemap URLs without an internal link (orphans)"],
    ).toEqual([url("/a")]);
  });
});

// ---------- canonical-form (P3-04) ----------

const canonicalRun = (snapshots: PageSnapshot[]) =>
  canonicalFormCheck.run(context({ pages: { status: "ok", snapshots } }));

const NOT_SELF = "Indexable pages are not self-canonical";

describe("AHREFS_MAP proofs: crawl.canonical-form", () => {
  it("A: Canonical points to 4XX", async () => {
    const result = await canonicalRun([
      snapshot("/a", { canonical: "/gone" }),
      snapshot("/gone", { status: 404 }),
    ]);
    expect(titles(result)[NOT_SELF]).toEqual([url("/a")]);
  });

  it("A: Canonical points to 5XX", async () => {
    const result = await canonicalRun([
      snapshot("/a", { canonical: "/broken" }),
      snapshot("/broken", { status: 503 }),
    ]);
    expect(titles(result)[NOT_SELF]).toEqual([url("/a")]);
  });

  it("A: Canonical points to redirect", async () => {
    const result = await canonicalRun([
      snapshot("/a", { canonical: "/old" }),
      moved("/old", "/a"),
    ]);
    expect(titles(result)[NOT_SELF]).toEqual([url("/a")]);
  });

  it("A: Non-canonical page specified as canonical one", async () => {
    // /a → /b, and /b itself canonicalises to /c.
    const result = await canonicalRun([
      snapshot("/a", { canonical: "/b" }),
      snapshot("/b", { canonical: "/c" }),
      snapshot("/c"),
    ]);
    expect(titles(result)[NOT_SELF]).toContain(url("/a"));
  });
});

// ---------- url-variants (P3-01) ----------

type Probe = VariantsData["probes"][number];

const variantRun = (probe: Probe) =>
  urlVariantsCheck.run(
    context({
      variants: { status: "ok", probes: [probe] },
      pages: { status: "ok", snapshots: [snapshot("/")] },
    }),
  );

const probe = (
  kind: Probe["kind"],
  from: string,
  finalUrl: string,
  hops: number[],
): Probe => ({
  kind,
  url: from,
  finalUrl,
  status: 200,
  redirectChain: hops.map((status) => ({ url: from, status })),
  title: null,
  words: 0,
});

describe("AHREFS_MAP proofs: crawl.url-variants", () => {
  it("A: HTTPS to HTTP redirect", async () => {
    const result = await variantRun(
      probe(
        "https-www",
        "https://www.example.com/",
        "http://example.com/",
        [301],
      ),
    );
    expect(statusOf(result, "P3-01")).toBe("OPEN");
    expect(result.findings[0]?.detail).toContain("ends at http://example.com/");
  });

  it("A: Canonical from HTTP to HTTPS", async () => {
    // The plain-HTTP URL serves the page (200) instead of a 301 to HTTPS.
    const result = await variantRun(
      probe("http-apex", "http://example.com/", "http://example.com/", []),
    );
    expect(statusOf(result, "P3-01")).toBe("OPEN");
    expect(result.findings[0]?.detail).toContain(
      "answers 200 (duplicate host)",
    );
  });
});

// ---------- redirected-links (P3-08) ----------

const linkRun = (snapshots: PageSnapshot[]) =>
  redirectedLinksCheck.run(context({ pages: { status: "ok", snapshots } }));

describe("AHREFS_MAP proofs: crawl.redirected-links", () => {
  it("A: Page has links to broken page", async () => {
    const result = await linkRun([
      snapshot("/", { links: ["/gone"] }),
      snapshot("/gone", { status: 404 }),
    ]);
    expect(statusOf(result, "P3-08")).toBe("OPEN");
    expect(result.findings[0]?.urls).toEqual([url("/")]);
  });

  it("A: Page has links to redirect", async () => {
    const result = await linkRun([
      snapshot("/", { links: ["/old"] }),
      moved("/old", "/new"),
    ]);
    expect(statusOf(result, "P3-08")).toBe("OPEN");
    expect(result.findings[0]?.urls).toEqual([url("/")]);
  });

  it("A: Broken redirect", async () => {
    const result = await linkRun([
      snapshot("/", { links: ["/old"] }),
      moved("/old", "/gone", 404),
    ]);
    expect(statusOf(result, "P3-08")).toBe("OPEN");
    expect(result.findings[0]?.detail).toContain("(final answer 404)");
  });

  it("A: Redirect chain", async () => {
    const result = await linkRun([
      snapshot("/", { links: ["/old"] }),
      moved("/old", "/new", 200, [301, 301]),
    ]);
    expect(statusOf(result, "P3-08")).toBe("OPEN");
  });
});

// ---------- head-tags (P4-01) ----------

const headPage = (title: string | null, h1: string[]): PageSnapshot => {
  const base = snapshot("/a");
  return {
    ...base,
    h1,
    head: { ...base.head, title, metaDescription: "About a" },
  };
};

const MISSING = "Pages with a missing title or not exactly one H1";

describe("AHREFS_MAP proofs: crawl.head-tags", () => {
  it("A: Title tag missing or empty", async () => {
    for (const title of [null, " "]) {
      const result = await headTagsCheck.run(
        context({
          pages: { status: "ok", snapshots: [headPage(title, ["A"])] },
        }),
      );
      expect(
        result.findings.find((f) => f.title === MISSING)?.detail,
      ).toContain("no title");
    }
  });

  it("A: Meta description tag missing or empty", async () => {
    const page = headPage("A · Brand", ["A"]);
    const result = await headTagsCheck.run(
      context({
        pages: {
          status: "ok",
          snapshots: [
            { ...page, head: { ...page.head, metaDescription: " " } },
          ],
        },
      }),
    );
    expect(statusOf(result, "P4-03")).toBe("OPEN");
  });

  it("A: H1 tag missing or empty", async () => {
    const result = await headTagsCheck.run(
      context({
        pages: { status: "ok", snapshots: [headPage("A · Brand", [])] },
      }),
    );
    expect(result.findings.find((f) => f.title === MISSING)?.detail).toContain(
      "0 H1s",
    );
  });
});

// ---------- hreflang (P3-24) ----------

const langPage = (
  path: string,
  alternates: [string, string][],
  overrides: Parameters<typeof snapshot>[1] = {},
): PageSnapshot => {
  const base = snapshot(path, overrides);
  return {
    ...base,
    head: {
      ...base.head,
      hreflang: alternates.map(([lang, href]) => ({ lang, href: url(href) })),
    },
  };
};

const langRun = (snapshots: PageSnapshot[]) =>
  hreflangCheck.run(context({ pages: { status: "ok", snapshots } }));

const INCOMPLETE = "Hreflang sets are not reciprocal / complete";

describe("AHREFS_MAP proofs: crawl.hreflang", () => {
  it("A: Self-referencing hreflang annotation missing", async () => {
    const result = await langRun([
      langPage("/en/", [
        ["de", "/de/"],
        ["x-default", "/de/"],
      ]),
    ]);
    const finding = result.findings.find((f) => f.title === INCOMPLETE);
    expect(finding?.detail).toContain("no self-reference");
  });

  it("A: Missing reciprocal hreflang (no return-tag)", async () => {
    const result = await langRun([
      langPage("/en/", [
        ["en", "/en/"],
        ["de", "/de/"],
        ["x-default", "/en/"],
      ]),
      langPage("/de/", []),
    ]);
    expect(statusOf(result, "P3-24")).toBe("OPEN");
    expect(result.findings.find((f) => f.title === INCOMPLETE)).toBeDefined();
  });

  it("A: Hreflang to non-canonical", async () => {
    const set: [string, string][] = [
      ["en", "/en/"],
      ["de", "/de/"],
      ["x-default", "/en/"],
    ];
    const result = await langRun([
      langPage("/en/", set),
      langPage("/de/", set, { canonical: "/en/" }),
    ]);
    const finding = result.findings.find((f) => f.title === INCOMPLETE);
    expect(finding?.detail).toContain(`canonical ${url("/en/")}`);
  });

  it("A: Hreflang to broken page", async () => {
    const result = await langRun([
      langPage("/en/", [
        ["en", "/en/"],
        ["de", "/de/"],
        ["x-default", "/en/"],
      ]),
      snapshot("/de/", { status: 404 }),
    ]);
    const finding = result.findings.find((f) => f.title === INCOMPLETE);
    expect(finding?.detail).toContain(`${url("/de/")} is 404`);
  });
});

// ---------- resource-status (SUPP-20) ----------

const resourceRun = (kind: "css" | "js") =>
  resourceStatusCheck.run(
    context({
      resources: {
        status: "ok",
        found: 1,
        resources: [
          {
            url: url(`/theme.${kind}`),
            kind,
            sourceUrls: [url("/")],
            probe: {
              status: 404,
              finalUrl: url(`/theme.${kind}`),
              method: "HEAD",
            },
          },
        ],
      },
    }),
  );

describe("AHREFS_MAP proofs: crawl.resource-status", () => {
  it("A: CSS broken", async () => {
    const result = await resourceRun("css");
    expect(result.findings.map((f) => f.title)).toEqual([
      "Stylesheet returns an error on 1 page",
    ]);
  });

  it("A: JavaScript broken", async () => {
    const result = await resourceRun("js");
    expect(result.findings.map((f) => f.title)).toEqual([
      "Script returns an error on 1 page",
    ]);
  });

  it("A: Page has broken JavaScript", async () => {
    const result = await resourceRun("js");
    expect(result.findings[0]?.urls).toEqual([url("/")]);
  });
});

// ---------- duplicates (P3-12) ----------

describe("AHREFS_MAP proofs: crawl.duplicates", () => {
  it("A: Duplicate pages without canonical", async () => {
    const html = `<main><p>${Array.from({ length: 300 }, (_, i) => `word${i}`).join(" ")}</p></main>`;
    const page = (path: string) => ({
      ...snapshot(path, { canonical: null }),
      ...mainTextFacts(html),
    });
    const result = await duplicatesCheck.run(
      context({ pages: { status: "ok", snapshots: [page("/a"), page("/b")] } }),
    );
    const finding = result.findings.find((f) =>
      f.title.includes("Near-duplicate"),
    );
    expect(finding?.urls).toEqual([url("/a"), url("/b")]);
  });
});
