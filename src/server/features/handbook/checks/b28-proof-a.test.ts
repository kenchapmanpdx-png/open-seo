// WO-B28-001: one proof per Semrush issue id (1–46) the existing check tests do not already reproduce.
import type { CheckResult } from "@/server/features/handbook/contracts/check";
import { describe, expect, it } from "vitest";
import type {
  PageSnapshot,
  ResourcesData,
  VariantsData,
} from "@/server/features/handbook/contracts/collectors";
import { canonicalFormCheck } from "./canonical-form";
import { context, ORIGIN, snapshot, statusOf } from "./check-test-fixtures";
import { headTagsCheck } from "./head-tags";
import { pageWeightCheck } from "./lab-performance";
import { redirectedLinksCheck } from "./redirected-links";
import { resourceStatusCheck } from "./resource-status";
import { urlInventoryCheck } from "./url-inventory";
import { urlVariantsCheck } from "./url-variants";

const pages = (snapshots: PageSnapshot[]) =>
  ({ pages: { status: "ok", snapshots } }) as const;

const withHead = (
  path: string,
  head: Partial<PageSnapshot["head"]>,
): PageSnapshot => {
  const s = snapshot(path);
  return { ...s, h1: [path], head: { ...s.head, ...head } };
};

const titles = (result: CheckResult) => result.findings.map((f) => f.title);

const resources = (list: ResourcesData["resources"]) =>
  resourceStatusCheck.run(
    context({
      resources: { status: "ok", found: list.length, resources: list },
    }),
  );

const resource = (
  url: string,
  kind: "img" | "css" | "js",
  status: number,
): ResourcesData["resources"][number] => ({
  url,
  kind,
  sourceUrls: [`${ORIGIN}/`],
  probe: { status, finalUrl: url, method: "HEAD" },
});

const variant = (
  kind: VariantsData["probes"][number]["kind"],
  url: string,
): VariantsData["probes"][number] => ({
  kind,
  url,
  finalUrl: url,
  status: 200,
  redirectChain: [],
  title: null,
  words: 0,
});

const variants = (probes: VariantsData["probes"]) =>
  urlVariantsCheck.run(
    context({
      variants: { status: "ok", probes },
      ...pages([snapshot("/")]),
    }),
  );

describe("WO-B28-001 Semrush proofs (ids 1–46)", () => {
  it("S2 4xx: an internal link to an un-crawled 404 URL opens P3-08", async () => {
    const result = await redirectedLinksCheck.run(
      context({
        ...pages([snapshot("/", { links: ["/missing"] })]),
        linkTargets: {
          status: "ok",
          found: 1,
          targets: [
            {
              url: `${ORIGIN}/missing`,
              sourceUrls: [`${ORIGIN}/`],
              probe: {
                status: 404,
                finalUrl: `${ORIGIN}/missing`,
                method: "HEAD",
              },
            },
          ],
        },
      }),
    );
    expect(statusOf(result, "P3-08")).toBe("OPEN");
  });

  it("S3 title missing: a page without a <title> opens P4-01", async () => {
    const result = await headTagsCheck.run(
      context(pages([withHead("/a", { title: null })])),
    );
    expect(statusOf(result, "P4-01")).toBe("OPEN");
    expect(
      result.findings.find((f) => f.title.includes("missing title"))?.detail,
    ).toContain("no title");
  });

  it("S8 broken internal link: a link to a crawled 404 page opens P3-08", async () => {
    const result = await redirectedLinksCheck.run(
      context(
        pages([
          snapshot("/", { links: ["/gone"] }),
          snapshot("/gone", { status: 404 }),
        ]),
      ),
    );
    expect(statusOf(result, "P3-08")).toBe("OPEN");
    expect(result.findings[0]?.detail).toContain(`${ORIGIN}/gone → 404`);
  });

  it("S14 broken external image: an off-site image that 404s opens SUPP-20", async () => {
    const result = await resources([
      resource("https://cdn.example.org/hero.jpg", "img", 404),
    ]);
    expect(statusOf(result, "SUPP-20")).toBe("OPEN");
  });

  it("S15 duplicate meta descriptions: two pages sharing one description open P4-01", async () => {
    const result = await headTagsCheck.run(
      context(
        pages([
          withHead("/a", { title: "A", metaDescription: "Same text" }),
          withHead("/b", { title: "B", metaDescription: "Same text" }),
        ]),
      ),
    );
    const dup = result.findings.find((f) => f.title.startsWith("Duplicate"));
    expect(dup?.itemIds).toEqual(["P4-01"]);
    expect(dup?.detail).toContain('description "same text" shared by 2 pages');
  });

  it("S17 invalid sitemap.xml: a sitemap that does not parse opens P3-12", async () => {
    const result = await urlInventoryCheck.run(
      context({
        sitemap: {
          status: "ok",
          sources: [
            {
              url: `${ORIGIN}/sitemap.xml`,
              status: 200,
              kind: "invalid",
              storageKey: null,
              errors: ["XML parse error: unclosed tag"],
            },
          ],
          urls: [],
        },
        ...pages([snapshot("/")]),
      }),
    );
    const finding = result.findings.find((f) => f.itemIds[0] === "P3-12");
    expect(finding?.detail).toContain("HTTP 200 (no <urlset>)");
  });

  it("S19 www resolve: www answering 200 without redirecting opens P3-01", async () => {
    const result = await variants([
      variant("https-www", "https://www.example.com/"),
    ]);
    expect(statusOf(result, "P3-01")).toBe("OPEN");
    expect(result.findings[0]?.detail).toContain("duplicate host");
  });

  it("S20 viewport not configured: a page with no viewport meta opens P4-04", async () => {
    const result = await headTagsCheck.run(
      context(pages([withHead("/a", { title: "A", viewport: null })])),
    );
    expect(statusOf(result, "P4-04")).toBe("OPEN");
  });

  it("S21 large HTML page size: a 2.5 MB HTML document opens P2-05", async () => {
    const result = await pageWeightCheck.run(
      context(pages([{ ...snapshot("/"), bytesRaw: 2_500_000 }])),
    );
    expect(titles(result)).toContain("HTML documents above 500 KB");
  });

  it("S32 HTTP homepage: http:// answering 200 without a redirect opens P3-01", async () => {
    const result = await variants([
      variant("http-apex", "http://example.com/"),
    ]);
    expect(statusOf(result, "P3-01")).toBe("OPEN");
  });

  it("S33 redirect chain on an internal link opens P3-08", async () => {
    const chained: PageSnapshot = {
      ...snapshot("/old"),
      finalUrl: `${ORIGIN}/new`,
      redirectChain: [
        { url: `${ORIGIN}/old`, status: 301 },
        { url: `${ORIGIN}/mid`, status: 301 },
      ],
    };
    const result = await redirectedLinksCheck.run(
      context(pages([snapshot("/", { links: ["/old"] }), chained])),
    );
    expect(statusOf(result, "P3-08")).toBe("OPEN");
  });

  it("S38 broken canonical: a canonical pointing at a 404 page opens P3-04", async () => {
    const result = await canonicalFormCheck.run(
      context(
        pages([
          snapshot("/a", { canonical: "/gone" }),
          snapshot("/gone", { status: 404 }),
        ]),
      ),
    );
    expect(statusOf(result, "P3-04")).toBe("OPEN");
    expect(titles(result)).toContain("Indexable pages are not self-canonical");
  });

  it("S41 broken internal JS and CSS: an own-host script 404 and stylesheet 500 open SUPP-20", async () => {
    const result = await resources([
      resource(`${ORIGIN}/app.js`, "js", 404),
      resource(`${ORIGIN}/site.css`, "css", 500),
    ]);
    expect(titles(result)).toEqual([
      "Stylesheet returns an error on 1 page",
      "Script returns an error on 1 page",
    ]);
  });

  it("S46 viewport width not set: initial-scale without width=device-width opens P4-04", async () => {
    const result = await headTagsCheck.run(
      context(
        pages([withHead("/a", { title: "A", viewport: "initial-scale=1" })]),
      ),
    );
    expect(
      result.findings.find((f) => f.itemIds[0] === "P4-04")?.detail,
    ).toContain("no width=device-width");
  });
});
