import { describe, expect, it } from "vitest";
import type { PageSnapshot } from "@/server/features/handbook/contracts/collectors";
import { context, snapshot, statusOf } from "./check-test-fixtures";
import { contractViolation } from "../engine/contract-violation";
import { REGISTRY } from "../registry";
import { suppLinksCheck, suppNofollowCheck } from "./supp-links";

function page(
  links: { href: string; text: string; target?: string; ariaLabel?: string }[],
): PageSnapshot {
  return {
    ...snapshot("/a"),
    links: links.map((l) => ({
      href: l.href,
      text: l.text,
      rel: null,
      target: l.target ?? null,
      ariaLabel: l.ariaLabel ?? null,
    })),
  };
}

const registry = new Map(REGISTRY.map((e) => [e.id, e]));
const run = (snapshots: PageSnapshot[]) =>
  suppLinksCheck.run(context({ pages: { status: "ok", snapshots } }));

const titles = async (snapshots: PageSnapshot[]) =>
  (await run(snapshots)).findings.map((f) => f.title);

describe("crawl.supp-links", () => {
  it("flags generic anchors (internal and external), unnamed links and internal new-tab targets", async () => {
    expect(
      await titles([
        page([
          { href: "https://example.com/pricing", text: "Read more »" },
          {
            href: "https://example.com/about",
            text: "About",
            target: "_blank",
          },
          { href: "https://other.org/", text: "Website", target: "_blank" },
          { href: "https://example.com/contact", text: " " },
        ]),
      ]),
    ).toEqual([
      expect.stringMatching(/^Generic anchor text .* internal links$/),
      expect.stringMatching(/^Generic anchor text .* external links$/),
      expect.stringMatching(/^Links with no anchor text/),
      expect.stringMatching(/^Internal links open a new tab/),
    ]);
  });

  it("ignores descriptive and aria-labelled links, in-page controls and external new-tab links", async () => {
    expect(
      await titles([
        page([
          {
            href: "https://example.com/pricing",
            text: "Read the pricing guide",
          },
          {
            href: "https://example.com/faq",
            text: "Learn more",
            ariaLabel: "Learn more about refunds",
          },
          { href: "https://other.org/", text: "Aveda", target: "_blank" },
          { href: "https://example.com/a#menu", text: "" },
          { href: "javascript:void(0)", text: "" },
          { href: "https://example.com/x", text: "", ariaLabel: "Instagram" },
        ]),
      ]),
    ).toEqual([]);
  });

  // Field test 7 (theogdenver.com home): <a aria-label="Learn More">Learn
  // More</a>. The aria-label is the link's name, and that name is generic.
  it("flags a link whose aria-label is itself generic", async () => {
    expect(
      await titles([
        page([
          {
            href: "https://example.com/private-events/",
            text: "Learn More",
            ariaLabel: "Learn More",
          },
        ]),
      ]),
    ).toEqual([
      expect.stringMatching(/^Generic anchor text .* internal links$/),
    ]);
  });
});

/** A page at `path` whose links are `[href, rel]` pairs. */
function linking(
  path: string,
  links: [string, string | null][],
  robotsMeta?: string,
): PageSnapshot {
  return {
    ...snapshot(path, robotsMeta ? { robotsMeta } : {}),
    links: links.map(([href, rel]) => ({
      href: `https://example.com${href}`,
      text: "Shop",
      rel,
      target: null,
      ariaLabel: null,
    })),
  };
}

const nofollow = (snapshots: PageSnapshot[], disallow: string[] = []) =>
  suppNofollowCheck.run(
    context({
      pages: { status: "ok", snapshots },
      robots: {
        status: "ok",
        hosts: [
          {
            host: "example.com",
            status: 200,
            storageKey: null,
            groups: [
              {
                userAgents: ["*"],
                rules: disallow.map((path) => ({ type: "disallow", path })),
              },
            ],
            sitemaps: [],
            parseWarnings: [],
          },
        ],
        decisions: [],
      },
    }),
  );

describe("crawl.supp-nofollow (SUPP-27)", () => {
  it("passes followed internal links and ignores nofollow external links", async () => {
    const result = await nofollow([
      {
        ...linking("/", [["/shop", null]]),
        links: [
          ...linking("/", [["/shop", null]]).links,
          {
            href: "https://other.org/",
            text: "Partner",
            rel: "nofollow",
            target: null,
            ariaLabel: null,
          },
        ],
      },
      linking("/shop", []),
    ]);
    expect(result.findings).toEqual([]);
    expect(statusOf(result, "SUPP-27")).toBe("PASS");
    // B28 exit (bluetreefunding.com): a PASS without evidence drops the check.
    expect(contractViolation(suppNofollowCheck, result, registry)).toBeNull();
  });

  it("opens S2 when every internal link to a page is nofollow, S3 when mixed", async () => {
    const result = await nofollow([
      linking("/", [
        ["/shop", "nofollow"],
        ["/blog", "nofollow noopener"],
      ]),
      linking("/about", [
        ["/shop", "nofollow"],
        ["/blog", null],
      ]),
      linking("/shop", []),
      linking("/blog", []),
    ]);
    const severity = (target: string) =>
      result.findings.find((f) => f.detail.startsWith(target))?.severity;
    expect(severity("https://example.com/shop")).toBe("S2");
    expect(severity("https://example.com/blog")).toBe("S3");
    expect(contractViolation(suppNofollowCheck, result, registry)).toBeNull();
  });

  it("exempts noindex, Disallowed and account / cart / search targets", async () => {
    const result = await nofollow(
      [
        linking("/", [
          ["/private", "nofollow"],
          ["/members/", "nofollow"],
          ["/cart", "nofollow"],
          ["/search?q=x", "nofollow"],
        ]),
        linking("/private", [], "noindex"),
        linking("/members/", []),
        linking("/cart", []),
        linking("/search?q=x", []),
      ],
      ["/members/"],
    );
    expect(result.findings).toEqual([]);
  });

  // WO-B30-007 (antiquecandleco.com): a nofollow link to a search-tracking
  // variant whose canonical is the clean product page does not hide that page.
  it("skips a target whose canonical is another URL", async () => {
    const result = await nofollow([
      linking("/", [["/products/box?_pos=1", "nofollow"]]),
      snapshot("/products/box?_pos=1", { canonical: "/products/box" }),
    ]);
    expect(result.findings).toEqual([]);
  });

  it("opens S3 for an indexable page whose robots meta says nofollow", async () => {
    const result = await nofollow([
      linking("/", [["/team", null]], "index, nofollow"),
      linking("/team", []),
    ]);
    expect(result.findings.map((f) => [f.severity, f.urls])).toEqual([
      ["S3", ["https://example.com/"]],
    ]);
  });
});
