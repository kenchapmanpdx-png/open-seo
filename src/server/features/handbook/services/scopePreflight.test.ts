import { sort } from "remeda";
import { describe, expect, it } from "vitest";
import { decideScope, type SitemapCensus } from "./scopePreflight";

const census = (
  sections: Record<string, number>,
  identitySections: string[] = [],
): SitemapCensus => {
  const list = Object.entries(sections).map(([section, count]) => ({
    section,
    count,
  }));
  return {
    total: list.reduce((n, s) => n + s.count, 0),
    sections: sort(list, (a, b) => b.count - a.count),
    paramShare: 0,
    identitySections,
  };
};

describe("decideScope (WO-B27-003)", () => {
  it("reads a small site, and a site of exactly the limit, whole", () => {
    expect(
      decideScope(census({ "/": 1, "/services/": 33 }), 500),
    ).toMatchObject({ excludePaths: [], inScope: 34 });
    expect(decideScope(census({ "/": 1, "/p/": 499 }), 500)).toMatchObject({
      excludePaths: [],
      inScope: 500,
    });
  });

  it("leaves out archives first, then stops once the count fits the limit", () => {
    // WO-B28-005 red case: antiquecandleco.com run dc996c0b, sitemap 609.
    // `/blogs/` out → 478 ≤ 500; `/pages/` used to go too (90 % target).
    const acc = census(
      {
        "/pages/": 216,
        "/products/": 154,
        "/blogs/": 131,
        "/collections/": 105,
        "/": 3,
      },
      ["/pages/"],
    );
    expect(decideScope(acc, 500)).toMatchObject({
      excludePaths: ["/blogs/"],
      inScope: 478,
    });
    const blog = census({ "/": 1, "/blog/": 300, "/tag/": 90, "/shop/": 200 });
    expect(decideScope(blog, 500).excludePaths).toEqual(["/blog/"]);
  });

  it("leaves out the smallest section that fits, else the largest and repeats", () => {
    const one = census({ "/": 1, "/a/": 300, "/b/": 150, "/c/": 100 });
    expect(decideScope(one, 500)).toMatchObject({
      excludePaths: ["/c/"],
      inScope: 451,
    });
    const two = census({ "/": 1, "/a/": 400, "/b/": 400, "/c/": 300 });
    expect(decideScope(two, 500)).toMatchObject({
      excludePaths: ["/a/", "/c/"],
      inScope: 401,
    });
  });

  it("keeps the section holding About / Contact unless nothing else fits", () => {
    const shop = census({ "/": 1, "/pages/": 100, "/shop/": 120, "/x/": 300 }, [
      "/pages/",
    ]);
    expect(decideScope(shop, 500).excludePaths).toEqual(["/shop/"]);
    const only = census({ "/": 1, "/pages/": 600 }, ["/pages/"]);
    expect(decideScope(only, 500).excludePaths).toEqual(["/pages/"]);
  });
});
