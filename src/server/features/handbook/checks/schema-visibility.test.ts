import { describe, expect, it } from "vitest";
import type { JsonLdNode } from "@/server/features/handbook/contracts/collectors";
import { context, ORIGIN, snapshot, statusOf } from "./check-test-fixtures";
import { extractHtmlFacts } from "../engine/html-facts";
import { schemaVisibilityCheck } from "./schema-visibility";

const TEXT = "Do you ship? Yes, worldwide. Widget costs $25.";

function run(pages: Record<string, JsonLdNode[]>, text = TEXT) {
  const snapshots = Object.keys(pages).map((path) => {
    const s = snapshot(path);
    return { ...s, markup: { ...s.markup, text } };
  });
  return schemaVisibilityCheck.run(
    context({
      pages: { status: "ok", snapshots },
      jsonld: {
        status: "ok",
        pages: Object.entries(pages).map(([path, nodes]) => ({
          url: `${ORIGIN}${path}`,
          blocks: [],
          nodes,
        })),
      },
    }),
  );
}

const faq = (answer: string): JsonLdNode => ({
  id: null,
  types: ["FAQPage"],
  properties: {
    mainEntity: [
      {
        "@type": "Question",
        name: "Do you ship?",
        acceptedAnswer: { "@type": "Answer", text: answer },
      },
    ],
  },
});

const product = (price: string): JsonLdNode => ({
  id: null,
  types: ["Product"],
  properties: {
    name: "Widget",
    hasMerchantReturnPolicy: { "@type": "MerchantReturnPolicy" },
    offers: { price, priceCurrency: "USD", availability: "InStock" },
  },
});

const videoNode = (embedUrl?: string): JsonLdNode => ({
  id: null,
  types: ["VideoObject"],
  properties: {
    name: "Furnace tune-up walkthrough",
    ...(embedUrl ? { embedUrl } : {}),
  },
});

describe("schema.visibility", () => {
  it("finds FAQ text that contains character references or React text separators", async () => {
    const answer =
      "It's simple & quick, isn't it? Yes. Fish 'n chips. a3 items";
    const { markup } = extractHtmlFacts(
      "<body><p>Do you ship?</p><p>It&#x27;s simple &amp; quick, isn&#39;t it?&nbsp;Yes. Fish &rsquo;n chips. a<!-- -->3<!-- --> items</p></body>",
      `${ORIGIN}/`,
    );
    expect(
      statusOf(await run({ "/a": [faq(answer)] }, markup.text), "P6-07"),
    ).toBe("PASS");
  });
  it("opens P6-07 when the marked-up answer is not visible", async () => {
    expect(
      statusOf(await run({ "/a": [faq("Yes, worldwide.")] }), "P6-07"),
    ).toBe("PASS");
    expect(statusOf(await run({ "/a": [faq("Only to Mars.")] }), "P6-07")).toBe(
      "OPEN",
    );
  });

  it("opens P6-07 when the same FAQ set is on two pages", async () => {
    const result = await run({
      "/a": [faq("Yes, worldwide.")],
      "/b": [faq("Yes, worldwide.")],
    });
    expect(statusOf(result, "P6-07")).toBe("OPEN");
  });

  it("takes a VideoObject with a player on the page as visible, title or not (P6-14)", async () => {
    const runWith = (nodes: JsonLdNode[], iframes: number) => {
      const s = snapshot("/v");
      const snap = {
        ...s,
        markup: {
          ...s.markup,
          text: TEXT,
          counts: { ...s.markup.counts, iframes },
        },
      };
      return schemaVisibilityCheck.run(
        context({
          pages: { status: "ok", snapshots: [snap] },
          jsonld: {
            status: "ok",
            pages: [{ url: `${ORIGIN}/v`, blocks: [], nodes }],
          },
        }),
      );
    };
    const embed = "https://www.youtube.com/embed/abc";
    expect(statusOf(await runWith([videoNode(embed)], 1), "P6-14")).toBe(
      "PASS",
    );
    expect(statusOf(await runWith([videoNode(embed)], 0), "P6-14")).toBe(
      "OPEN",
    );
    expect(statusOf(await runWith([videoNode()], 1), "P6-14")).toBe("OPEN");
  });

  // antiquecandleco.com F15 (field round 3): a review app prints its own
  // Product node (name + reviews, no offers) beside the theme's full one.
  it("does not judge a second, offer-less Product node of the same product (P6-13)", async () => {
    const reviewOnly: JsonLdNode = {
      id: null,
      types: ["Product"],
      properties: { name: "Widget", aggregateRating: { ratingValue: 5 } },
    };
    expect(
      statusOf(await run({ "/p": [product("25"), reviewOnly] }), "P6-13"),
    ).toBe("PASS");
    expect(statusOf(await run({ "/p": [reviewOnly] }), "P6-13")).toBe("OPEN");
  });

  it("opens P6-13 when the product price is not in the text", async () => {
    expect(statusOf(await run({ "/p": [product("25")] }), "P6-13")).toBe(
      "PASS",
    );
    expect(statusOf(await run({ "/p": [product("30")] }), "P6-13")).toBe(
      "OPEN",
    );
  });

  it("counts sameAs on a LocalBusiness subtype as the Organization's (P6-09)", async () => {
    const store: JsonLdNode = {
      id: null,
      types: ["Dentist"],
      properties: {
        name: "Spark Dental",
        alternateName: ["Spark", "spark.test"],
        sameAs: ["https://www.yelp.com/biz/x", "https://www.facebook.com/x"],
      },
    };
    expect(statusOf(await run({ "/": [store] }), "P6-09")).toBe("PASS");
  });
});
