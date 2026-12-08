import { describe, expect, it } from "vitest";
import { extractHtmlFacts } from "@/server/features/handbook/engine/html-facts";
import { context, snapshot, statusOf } from "./check-test-fixtures";
import { imageWeightCheck } from "./image-weight";

const url = "https://example.com/";

/** A rendered page with named images (B30 exit P2-05 list). */
const pageOf = (path: string, images: [string, number][]) => ({
  url: `https://example.com/${path}`,
  js: {
    finalUrl: `https://example.com/${path}`,
    status: 200,
    renderedKey: path,
    words: 100,
    requests: images.map(([name, transferBytes]) => ({
      url: `https://example.com/img/${name}`,
      resourceType: "image",
      status: 200,
      transferBytes,
    })),
    opacityZeroWords: 0,
    firstScreenActions: [],
  },
  noJs: { status: 200, nojsKey: "n", words: 100 },
  firstScreenKey: null,
  consoleErrors: [],
});

const run = (images: Array<number | null>, host = "example.com") =>
  imageWeightCheck.run(
    context({
      render: {
        status: "ok",
        pages: [
          {
            url,
            js: {
              finalUrl: url,
              status: 200,
              renderedKey: "k",
              words: 100,
              requests: images.map((transferBytes, i) => ({
                url: `https://${host}/img/${i}.jpg`,
                resourceType: "image",
                status: 200,
                transferBytes,
              })),
              opacityZeroWords: 0,
              firstScreenActions: [],
            },
            noJs: { status: 200, nojsKey: "n", words: 100 },
            firstScreenKey: null,
            consoleErrors: [],
          },
        ],
      },
    }),
  );

describe("perf.image-weight", () => {
  it("opens P2-05 for an image over 500 KB", async () => {
    const result = await run([600_000, 20_000]);
    expect(statusOf(result, "P2-05")).toBe("OPEN");
    expect(result.findings[0].detail).toContain("img/0.jpg");
    expect(result.findings[0].detail).not.toContain("img/1.jpg");
  });

  it("ignores images whose transfer size is unknown", async () => {
    const result = await run([null, 20_000]);
    expect(statusOf(result, "P2-05")).toBe("PASS");
  });

  it("budgets a lazy image by its data-src size attributes (WO-B25-010)", async () => {
    const page = snapshot("/");
    const lazy = `<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="${url}img/0.jpg" width="100" height="100">`;
    const result = await imageWeightCheck.run(
      context({
        pages: {
          status: "ok",
          snapshots: [{ ...page, images: extractHtmlFacts(lazy, url).images }],
        },
        render: {
          status: "ok",
          pages: [
            {
              url,
              js: {
                finalUrl: url,
                status: 200,
                renderedKey: "k",
                words: 100,
                requests: [
                  {
                    url: `${url}img/0.jpg`,
                    resourceType: "image",
                    status: 200,
                    transferBytes: 400_000,
                  },
                ],
                opacityZeroWords: 0,
                firstScreenActions: [],
              },
              noJs: { status: 200, nojsKey: "n", words: 100 },
              firstScreenKey: null,
              consoleErrors: [],
            },
          ],
        },
      }),
    );
    expect(result.findings[0]?.detail).toContain("width×height budget");
  });

  // WO-B30-006: apexhm.com own images at 134 / 178 kB opened nothing.
  it("opens P2-05 for an own image over 100 kB, not at 99 kB", async () => {
    expect(statusOf(await run([99_000]), "P2-05")).toBe("PASS");
    const result = await run([101_000]);
    expect(statusOf(result, "P2-05")).toBe("OPEN");
    expect(result.findings[0].detail).toContain("101 KB (> 100 KB)");
  });

  it.each(["cdn.example.com", "cdn.shopify.com"])(
    "counts an image on the site's own CDN host (%s)",
    async (host) => {
      expect(statusOf(await run([150_000], host), "P2-05")).toBe("OPEN");
    },
  );

  // B30 exit (apexhm.com): a 186 KB hero on 27 pages filled the 10-line list,
  // so the 137 KB form image on one page was never named.
  it("names each oversized image once, however many pages repeat a bigger one", async () => {
    const result = await imageWeightCheck.run(
      context({
        render: {
          status: "ok",
          pages: [
            ...Array.from({ length: 12 }, (_, i) =>
              pageOf(`p${i}/`, [["hero.jpg", 186_000]]),
            ),
            pageOf("apply/", [
              ["hero.jpg", 186_000],
              ["form.png", 137_000],
            ]),
          ],
        },
      }),
    );
    const detail = result.findings[0].detail;
    expect(detail).toContain("https://example.com/img/form.png — 137 KB");
    expect(detail.match(/img\/hero\.jpg/g)).toHaveLength(1);
    expect(detail).toContain("on 13 pages");
  });

  it("does not judge a third-party image by size", async () => {
    expect(statusOf(await run([600_000], "ads.example.net"), "P2-05")).toBe(
      "PASS",
    );
  });
});

// WO-B31-010: apexhm.com Untitled-2.jpg (182 KB) sat only on an unrendered
// team-member page, so P2-05 never measured it.
describe("own images on unrendered pages (WO-B31-010)", () => {
  it("names an own image over 100 KB sized by the probe on an unrendered page", async () => {
    const team = snapshot("/team/karley/");
    const html = `<img src="${url}img/Untitled-2.jpg"><img src="https://cdn.other.test/x.jpg">`;
    const result = await imageWeightCheck.run(
      context({
        pages: {
          status: "ok",
          snapshots: [
            { ...team, images: extractHtmlFacts(html, team.url).images },
          ],
        },
        render: {
          status: "ok",
          pages: [pageOf("", [["small.jpg", 20_000]])],
          mediaSizes: [
            { url: `${url}img/Untitled-2.jpg`, bytes: 182_318, method: "head" },
            {
              url: "https://cdn.other.test/x.jpg",
              bytes: 900_000,
              method: "head",
            },
          ],
        },
      }),
    );
    expect(statusOf(result, "P2-05")).toBe("OPEN");
    expect(result.findings[0].detail).toContain(
      `${url}img/Untitled-2.jpg — 182 KB (> 100 KB) on ${team.url}`,
    );
    expect(result.findings[0].detail).not.toContain("cdn.other.test");
  });
});
