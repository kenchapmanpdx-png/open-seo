import { describe, expect, it } from "vitest";
import { withoutSuggestions } from "./suggestion-blocks";

const page = (after: string) =>
  `<html><body class="template-product"><main id="MainContent"><section class="main-product"><h1>Candle Gift Bag</h1><p>A cotton bag for one candle.</p></section>${after}</main><footer>Shop hours</footer></body></html>`;

describe("withoutSuggestions (B33 WO-001)", () => {
  it("takes out a block named as recommendations (Shopify theme, antiquecandleco.com)", () => {
    const { html, words } = withoutSuggestions(
      page(
        '<section class="shopify-section"><div class="section-related-products"><product-recommendations class="related-products"><h2>You may also like</h2><ul><li>Pine candle $38.00</li></ul></product-recommendations></div></section>',
      ),
    );
    expect(html).toContain("A cotton bag for one candle.");
    expect(html).toContain("Shop hours");
    expect(html).not.toContain("Pine candle");
    expect(words).toBe(7);
  });

  it("takes out a block that only its heading names, and stops at the page's own text", () => {
    const { html } = withoutSuggestions(
      page(
        "<div class='x'><p>Burns for forty hours.</p><div class='y'><div><h3>Customers also bought</h3></div><p>Wick trimmer</p></div></div>",
      ),
    );
    expect(html).toContain("Burns for forty hours.");
    expect(html).not.toContain("Wick trimmer");
  });

  it("leaves a wrapper alone in which the page's own sections follow", () => {
    const own = page(
      "<div><h2>Related products</h2><p>Wick trimmer</p><h2>Care</h2><p>Trim the wick.</p></div>",
    );
    expect(withoutSuggestions(own).html).toContain("Trim the wick.");
  });

  it("never takes out the page itself", () => {
    const own = page("<p>More text.</p>").replace(
      "main-product",
      "product-recommendations",
    );
    expect(withoutSuggestions(own)).toEqual({ html: own, words: 0 });
    const guide = page(
      '<p class="recommended-dosage">Take one a day.</p><h2>Recommended settings</h2><p>Use medium heat.</p>',
    );
    expect(withoutSuggestions(guide)).toEqual({ html: guide, words: 0 });
  });
});
