import { describe, expect, it } from "vitest";
import type { PageSnapshot } from "@/server/features/handbook/contracts/collectors";
import { extractHtmlFacts } from "../engine/html-facts";
import { context, ORIGIN, pageProfile, snapshot } from "./check-test-fixtures";
import { suppAeoCheck } from "./supp-aeo";

const flagged = async (item: string, snapshots: PageSnapshot[]) =>
  (
    await suppAeoCheck.run(context({ pages: { status: "ok", snapshots } }))
  ).findings
    .filter((f) => f.itemIds.includes(item))
    .flatMap((f) => f.urls);

const withRobots = (path: string, robotsMeta: string) =>
  snapshot(path, { robotsMeta });

/** Snapshot whose markup comes from parsing `body` (raw-HTML path). */
function fromHtml(path: string, body: string): PageSnapshot {
  const base = snapshot(path);
  const facts = extractHtmlFacts(`<html><body>${body}</body></html>`, base.url);
  return { ...base, wordsRaw: facts.words, markup: facts.markup };
}

describe("crawl.supp-aeo", () => {
  it("flags max-snippet below 160 characters only", async () => {
    expect(
      await flagged("SUPP-13", [
        withRobots("/a", "max-snippet:-1"),
        withRobots("/b", "index, max-snippet:159"),
        withRobots("/c", "max-snippet:160"),
      ]),
    ).toEqual([`${ORIGIN}/b`]);
  });

  it("flags a UA-specific nosnippet in X-Robots-Tag", async () => {
    const page = { ...snapshot("/x"), xRobotsTag: "googlebot: nosnippet" };
    expect(await flagged("SUPP-13", [page])).toEqual([`${ORIGIN}/x`]);
  });

  it("flags data-nosnippet around the first answer paragraph, not a later one", async () => {
    const answer = `<p>${"Entry closes on Friday at noon for every race. ".repeat(2)}</p>`;
    const filler = `<p>${"More detail about the course and the rules. ".repeat(12)}</p>`;
    const nav = "<nav><p>Home · Events · Results · Contact</p></nav>";
    const first = fromHtml(
      "/first",
      `${nav}<div data-nosnippet>${answer}</div>${filler}`,
    );
    const later = fromHtml(
      "/later",
      `${nav}${answer}<div data-nosnippet>${filler.slice(0, 120)}</p></div>${filler}`,
    );
    expect(await flagged("SUPP-13", [first, later])).toEqual([
      `${ORIGIN}/first`,
    ]);
  });

  it("flags three list-like lines outside list markup, not two", async () => {
    const three = fromHtml(
      "/three",
      "<p>• Bring water<br>• Wear the bib<br>• Check in by 8</p>",
    );
    const two = fromHtml("/two", "<p>• Bring water<br>• Wear the bib</p>");
    expect(await flagged("SUPP-14", [three, two])).toEqual([`${ORIGIN}/three`]);
  });

  it("finds an FAQ answer in the raw text when an inline link sits before punctuation (SUPP-16)", async () => {
    const page = fromHtml(
      "/faq",
      `<p>We repair <a href="/x">dripping faucets</a>, showerheads, running toilets and leaking pipes in every home across the north shore towns.</p>`,
    );
    const profile = pageProfile(page.url, {
      pageType: "faq",
      faqPairs: [
        {
          question: "What do you repair?",
          answerWords: 20,
          standsAlone: true,
          quote:
            "We repair dripping faucets, showerheads, running toilets and leaking pipes in every home across the north shore towns.",
        },
      ],
    });
    const result = await suppAeoCheck.run({
      ...context({ pages: { status: "ok", snapshots: [page] } }),
      pageProfiles: [profile],
    });
    const detail = result.findings
      .filter((f) => f.itemIds.includes("SUPP-16"))
      .map((f) => f.detail)
      .join("\n");
    expect(detail).not.toContain("not in raw HTML");
  });

  it("takes an FAQ as in the raw HTML when its question is there, even if the AI quote is reworded (SUPP-16)", async () => {
    const page = fromHtml(
      "/p",
      "<details><summary>Can I create my own bundle combo?</summary><p>Yes. Pick any four scents in the bundle builder and we pour them for you within three days.</p></details>",
    );
    const profile = pageProfile(page.url, {
      pageType: "product",
      faqPairs: [
        {
          question: "Can I create my own bundle combo?",
          answerWords: 17,
          standsAlone: true,
          quote:
            "Yes — pick any four scents in our bundle builder; we pour them within three days.",
        },
      ],
    });
    const result = await suppAeoCheck.run({
      ...context({ pages: { status: "ok", snapshots: [page] } }),
      pageProfiles: [profile],
    });
    const detail = result.findings
      .filter((f) => f.itemIds.includes("SUPP-16"))
      .map((f) => f.detail)
      .join("\n");
    expect(detail).not.toContain("not in raw HTML");
  });
});
