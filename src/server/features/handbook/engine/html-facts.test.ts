import { describe, expect, it } from "vitest";
import { extractHtmlFacts } from "./html-facts";

const robots = (c: string) => `<meta name="robots" content="${c}">`;

describe("extractHtmlFacts markup", () => {
  it("adds a space between block elements only, not inside a word split by inline tags (WO-B26-007)", () => {
    const facts = extractHtmlFacts(
      `<body><a href="/"><span>Zebra<span class="c">Thrive</span></span></a><nav><a href="/a">One</a><a href="/b">Two</a></nav><h1><span class="block">Built</span><span class="block">for You</span></h1><p>1<sup>st</sup> <b>W</b>ord</p><p>Next</p></body>`,
      "https://example.com/",
    );
    expect(facts.markup.text).toBe(
      "ZebraThrive One Two Built for You 1st Word Next",
    );
    expect(facts.links[0].text).toBe("ZebraThrive");
  });

  it("records headings with their landmark, scripts, head links and link targets", () => {
    const facts = extractHtmlFacts(
      `<html><head>
        <script src="/a.js" defer></script>
        <link rel="preload" href="/hero.jpg" as="image">
        <link rel="canonical" href="/">
      </head><body>
        <nav aria-label="Primary"><h2>Menu</h2><a href="https://x.test/" target="_blank">X</a></nav>
        <main><h1>Title</h1><ul><li>a</li></ul><button aria-label="Close"></button></main>
        <script>var hidden = "not text";</script>
      </body></html>`,
      "https://example.com/",
    );
    expect(facts.markup.headings).toEqual([
      { level: 2, text: "Menu", landmark: "nav" },
      { level: 1, text: "Title", landmark: null },
    ]);
    expect(facts.markup.scripts[0]).toMatchObject({
      src: "https://example.com/a.js",
      defer: true,
      inHead: true,
    });
    expect(facts.markup.headLinks).toEqual([
      {
        rel: "preload",
        href: "https://example.com/hero.jpg",
        as: "image",
        type: null,
      },
    ]);
    expect(facts.links[0]?.target).toBe("_blank");
    expect(facts.markup).toMatchObject({
      mainCount: 1,
      navLabels: ["Primary"],
      buttons: [{ text: "", ariaLabel: "Close" }],
      counts: { lists: 1 },
    });
    expect(facts.markup.text).not.toContain("not text");
  });

  it("records the doctype and http-equiv metas", () => {
    const html = `<head><meta http-equiv="Refresh" content="0;url=/b/"></head><body></body>`;
    const withDoctype = extractHtmlFacts(
      `<!DOCTYPE html>${html}`,
      "https://example.com/a",
    );
    expect(withDoctype.doctype).toBe("!DOCTYPE html");
    expect(withDoctype.head.meta["http-equiv:refresh"]).toBe("0;url=/b/");
    expect(extractHtmlFacts(html, "https://example.com/a").doctype).toBeNull();
  });

  it("collects prose paragraphs with the preceding H2, skipping landmarks, lists and quotes", () => {
    const facts = extractHtmlFacts(
      `<body><header><p>Header</p></header><main>
        <p>Intro <b>bold</b><br>line</p><h2>One</h2><p>First</p>
        <ul><li><p>Item</p></li></ul><blockquote><p>Quote</p></blockquote>
        <aside><h2>Related</h2><p>Aside</p></aside><h2>Two</h2><p>Second</p>
      </main><footer><p>Footer</p></footer></body>`,
      "https://example.com/",
    );
    expect(facts.markup.prose).toEqual([
      { h2: -1, text: "Intro bold line" },
      { h2: 0, text: "First" },
      { h2: 1, text: "Second" },
    ]);
  });

  it("merges every robots meta into one directive set (WO-B30-001)", () => {
    const head = (metas: string) =>
      extractHtmlFacts(`<html><head>${metas}</head></html>`, "https://x.test/")
        .head;
    expect(head(robots("noindex") + robots("noindex")).robotsMeta).toBe(
      "noindex",
    );
    expect(
      head(robots("max-image-preview:large") + robots("noodp")).robotsMeta,
    ).toBe("max-image-preview:large, noodp");
    const bot = head(
      '<meta name="googlebot" content="nosnippet"><meta name="googlebot" content="noindex">',
    );
    expect(bot.meta.googlebot).toBe("nosnippet, noindex");
    expect(bot.robotsMeta).toBeNull();
  });

  it("fills the text cap with collapsed text, so a cut page reads as cut", () => {
    const para = `<p>${"word ".repeat(10)}</p>${" ".repeat(200)}\n`;
    const facts = extractHtmlFacts(
      `<html><body>${para.repeat(1000)}</body></html>`,
      "https://example.com/",
    );
    expect(facts.markup.text.length).toBe(20_000);
  });
});
