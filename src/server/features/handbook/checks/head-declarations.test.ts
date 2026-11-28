import { describe, expect, it } from "vitest";
import { extractHtmlFacts } from "@/server/features/handbook/engine/html-facts";
import { context, snapshot, statusOf } from "./check-test-fixtures";
import { headDeclarationsCheck } from "./head-declarations";

function page(path: string, html: string, contentType = "text/html") {
  const base = snapshot(path);
  return {
    ...base,
    contentType,
    head: extractHtmlFacts(html, base.url).head,
  };
}

const run = (snapshots: ReturnType<typeof page>[]) =>
  headDeclarationsCheck.run(context({ pages: { status: "ok", snapshots } }));

describe("crawl.head-declarations (WO-B28-002 #10 / #11)", () => {
  it("opens SUPP-31 on a missing or invalid lang and SUPP-32 when no charset is declared", async () => {
    const result = await run([
      page("/a", "<html><head><title>A</title></head></html>"),
      page("/b", '<html lang="en_US"><head></head></html>'),
    ]);
    const lang = result.findings.find((f) => f.itemIds.includes("SUPP-31"));
    expect(lang?.detail).toContain("no lang attribute on <html>");
    expect(lang?.detail).toContain('lang="en_US" is not a language code');
    const charset = result.findings.find((f) => f.itemIds.includes("SUPP-32"));
    expect(charset?.urls).toHaveLength(2);
  });

  it("passes when lang is valid and the charset comes from the meta tag, http-equiv or the header", async () => {
    const result = await run([
      page(
        "/a",
        '<html lang="en-GB"><head><meta charset="utf-8"></head></html>',
      ),
      page(
        "/b",
        '<html lang="es-419"><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head></html>',
      ),
      page(
        "/c",
        '<html lang="de"><head></head></html>',
        "text/html; charset=UTF-8",
      ),
    ]);
    expect(statusOf(result, "SUPP-31")).toBe("PASS");
    expect(statusOf(result, "SUPP-32")).toBe("PASS");
  });
});
