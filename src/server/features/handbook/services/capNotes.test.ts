import { describe, expect, it } from "vitest";
import { capNotes } from "./capNotes";
import type { CrawlScope } from "@/server/features/handbook/contracts/exports";

const audit = (pagesCrawled: number, maxPages: number) => ({
  pagesCrawled,
  config: JSON.stringify({ maxPages, lighthouseStrategy: "auto" }),
});

// WO-B27-003 / 004: a run that stored its scope quotes one limit.
const scope = (over: Partial<CrawlScope> = {}): CrawlScope => ({
  limit: 500,
  sitemapTotal: 34,
  sitemapInScope: 34,
  leftOut: [],
  sitemapUnread: [],
  notFollowed: 0,
  variants: { sampled: 0, skipped: 0 },
  ...over,
});

describe("capNotes", () => {
  // WO-B27-001: the read mode is one info line at the top.
  it("states that the site was read with the short app name", () => {
    expect(
      capNotes({ coverageCapped: false, coverageRead: 9 }, null, {
        shortName: true,
      }),
    ).toEqual([
      "This site refuses the app's full crawler name; pages were read with the short name OpenSEO-Handbook/1.0.",
    ]);
  });

  // WO-B27-090: pages the render did not read are counted by reason and listed.
  it("states the pages not rendered and why", () => {
    const [note] = capNotes({ coverageCapped: false, coverageRead: 3 }, null, {
      unrendered: [
        { url: "https://a.test/x", reason: "render time limit" },
        { url: "https://a.test/y", reason: "sidecar timeout" },
      ],
    });
    expect(note).toBe(
      "Not rendered in a browser: 2 pages (render time limit 1, sidecar timeout 1); checks that need the rendered page skip them: https://a.test/x, https://a.test/y.",
    );
  });

  it("names the Handbook page limit when Handbook coverage was capped", () => {
    expect(
      capNotes({ coverageCapped: true, coverageRead: 80 }, audit(30, 500)),
    ).toEqual([
      "Handbook stopped at its page or time limit: 80 pages read; results are incomplete.",
    ]);
  });

  it("no longer adds a separate site-audit limit line (WO-B29-001)", () => {
    expect(
      capNotes({ coverageCapped: false, coverageRead: 80 }, audit(50, 50)),
    ).toEqual([]);
  });

  it("states the sections the user left out", () => {
    const scoped = {
      pagesCrawled: 10,
      config: JSON.stringify({
        maxPages: 500,
        lighthouseStrategy: "auto",
        excludePaths: ["/blog/", "/tag/"],
      }),
    };
    expect(
      capNotes({ coverageCapped: false, coverageRead: 10 }, scoped),
    ).toEqual(["Sections left out: /blog/, /tag/."]);
  });

  it("adds no note when neither limit was reached or there is no audit", () => {
    expect(
      capNotes({ coverageCapped: false, coverageRead: 40 }, audit(40, 500)),
    ).toEqual([]);
    expect(capNotes({ coverageCapped: false, coverageRead: 40 }, null)).toEqual(
      [],
    );
  });

  it("a small site read whole gets no scope note", () => {
    expect(
      capNotes({ coverageCapped: false, coverageRead: 34 }, audit(34, 500), {
        scope: scope(),
      }),
    ).toEqual([]);
  });

  // WO-B29-001: one cap line per case (red case: run hb-520f3f66).
  const capped = (read: number, over: Partial<CrawlScope>) =>
    capNotes({ coverageCapped: true, coverageRead: read }, audit(500, 500), {
      scope: scope(over),
    });

  it("limit reached after every in-scope page: no 'incomplete'", () => {
    expect(
      capped(500, {
        sitemapTotal: 608,
        sitemapInScope: 477,
        leftOut: [{ section: "/blogs/", count: 131 }],
        notFollowed: 36,
        variants: { sampled: 5, skipped: 1119 },
      }),
    ).toEqual([
      "Scope: 477 of 608 sitemap pages; left out /blogs/ (131); page limit 500.",
      "Page limit 500 reached after every in-scope page was read; 36 extra pages found through links were not followed.",
      "1119 parameter variants of known pages skipped (5 read as samples).",
    ]);
  });

  it("limit reached with in-scope pages unread: the only partial case", () => {
    expect(
      capped(500, {
        sitemapInScope: 600,
        sitemapUnread: [
          {
            section: "/pages/",
            urls: ["https://s.test/a", "https://s.test/b"],
          },
        ],
        notFollowed: 7,
      }),
    ).toEqual([
      "Page limit 500 reached: 2 in-scope pages not read (listed on the run); results are partial.",
    ]);
  });

  it("time limit: its own line, with the same unread count", () => {
    expect(
      capped(320, {
        sitemapUnread: [{ section: "/p/", urls: ["https://s.test/p/1"] }],
      }),
    ).toEqual([
      "Time limit reached: 1 in-scope page not read (listed on the run); results are partial.",
    ]);
  });

  it("no sitemap: counts read and not followed", () => {
    expect(capped(500, { sitemapTotal: null, notFollowed: 12 })).toEqual([
      "No sitemap; scope was decided while crawling (page limit 500).",
      "Page limit 500 reached: 500 pages read; 12 extra pages found through links were not followed.",
    ]);
  });

  it("names subdomains the run did not read (WO-B28-005)", () => {
    expect(
      capNotes({ coverageCapped: false, coverageRead: 34 }, audit(34, 500), {
        scope: scope({
          subdomainsNotRead: ["help.s.test", "shop.s.test"],
        }),
      }),
    ).toEqual(["help.s.test, shop.s.test not read: main host only."]);
  });
});
