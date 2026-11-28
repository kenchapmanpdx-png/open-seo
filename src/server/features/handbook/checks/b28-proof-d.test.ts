import { describe, expect, it } from "vitest";
import type { PageSnapshot } from "@/server/features/handbook/contracts/collectors";
import { context, ORIGIN, snapshot, statusOf } from "./check-test-fixtures";
import { headTagsCheck } from "./head-tags";
import { hreflangCheck } from "./hreflang";
import { redirectedLinksCheck } from "./redirected-links";
import { urlInventoryCheck } from "./url-inventory";

// WO-B28-002: proof rows for the AHREFS_MAP `ids(...)` entries WO-001 left
// unclassified (b28-proof-c.test.ts holds the rest).

const url = (path: string) => new URL(path, ORIGIN).href;
const pages = (snapshots: PageSnapshot[]) =>
  ({ status: "ok", snapshots }) as const;

const inventory = (locs: string[], snapshots: PageSnapshot[]) =>
  urlInventoryCheck.run(
    context({
      sitemap: {
        status: "ok",
        sources: [
          {
            url: url("/sitemap.xml"),
            status: 200,
            kind: "urlset",
            storageKey: null,
            errors: [],
          },
        ],
        urls: locs.map((p) => ({
          loc: url(p),
          lastmod: null,
          source: url("/sitemap.xml"),
        })),
      },
      pages: pages(snapshots),
    }),
  );

const urlsOf = async (result: ReturnType<typeof inventory>, title: string) =>
  (await result).findings.find((f) => f.title === title)?.urls;

describe("AHREFS_MAP proofs (WO-B28-002)", () => {
  it("A: Orphan page", async () => {
    expect(
      await urlsOf(
        inventory(["/lonely"], [snapshot("/"), snapshot("/lonely")]),
        "Sitemap URLs without an internal link (orphans)",
      ),
    ).toEqual([url("/lonely")]);
  });

  it("A: Non-canonical page in sitemap", async () => {
    const result = inventory(
      ["/a"],
      [
        snapshot("/", { links: ["/a", "/b"] }),
        snapshot("/a", { canonical: "/b" }),
        snapshot("/b"),
      ],
    );
    expect(
      await urlsOf(result, "Sitemap <loc> canonicalises to another URL"),
    ).toEqual([url("/a")]);
  });

  it("A: Page has links to redirect", async () => {
    const moved: PageSnapshot = {
      ...snapshot("/old"),
      finalUrl: url("/new"),
      redirectChain: [{ url: url("/old"), status: 301 }],
    };
    const result = await redirectedLinksCheck.run(
      context({ pages: pages([snapshot("/", { links: ["/old"] }), moved]) }),
    );
    expect(statusOf(result, "P3-08")).toBe("OPEN");
    expect(result.findings[0]?.urls).toEqual([url("/")]);
  });

  it("A: Meta description tag missing or empty", async () => {
    const base = snapshot("/a");
    const page: PageSnapshot = {
      ...base,
      h1: ["A"],
      head: { ...base.head, title: "A · Brand", metaDescription: " " },
    };
    const result = await headTagsCheck.run(context({ pages: pages([page]) }));
    expect(statusOf(result, "P4-03")).toBe("OPEN");
  });

  it("A: Missing reciprocal hreflang (no return-tag)", async () => {
    const en = snapshot("/en/");
    const result = await hreflangCheck.run(
      context({
        pages: pages([
          {
            ...en,
            head: {
              ...en.head,
              hreflang: [
                { lang: "en", href: url("/en/") },
                { lang: "de", href: url("/de/") },
                { lang: "x-default", href: url("/en/") },
              ],
            },
          },
          snapshot("/de/"),
        ]),
      }),
    );
    expect(statusOf(result, "P3-24")).toBe("OPEN");
  });
});
