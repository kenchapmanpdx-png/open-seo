import type { HandbookCheck } from "@/server/features/handbook/contracts/check";
import type { PageSnapshot } from "@/server/features/handbook/contracts/collectors";
import { createResult, normalizeUrl } from "./support";

/**
 * SUPP-31 / SUPP-32 (WO-B28-002 #10 / #11, Semrush 114 / 115, Ahrefs "HTML
 * lang invalid"): the page's `<html lang>` is missing or not a language
 * code, and the character encoding is declared nowhere (no `charset` in the
 * Content-Type header, no `<meta charset>`, no http-equiv Content-Type).
 * Read from the crawl snapshot; a site template problem, so one finding per
 * item listing the pages. Split from head-tags.ts (max-lines).
 */
const ITEMS = ["SUPP-31", "SUPP-32"];
const LANG_CODE = /^[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?$/i;
const MAX_ROWS = 30;

const indexableHtml = (s: PageSnapshot) =>
  s.status === 200 &&
  normalizeUrl(s.finalUrl) === normalizeUrl(s.url) &&
  /html/i.test(s.contentType ?? "html");

const langProblem = (s: PageSnapshot) => {
  const lang = s.head.lang?.trim() ?? "";
  if (!lang) return "no lang attribute on <html>";
  return LANG_CODE.test(lang) ? null : `lang="${lang}" is not a language code`;
};

const charsetDeclared = (s: PageSnapshot) =>
  /charset\s*=/i.test(s.contentType ?? "") ||
  Boolean(s.head.meta.charset?.trim()) ||
  /charset\s*=/i.test(s.head.meta["http-equiv:content-type"] ?? "");

const excerpt = (s: PageSnapshot) =>
  [
    `Content-Type: ${s.contentType ?? "(none)"}`,
    `<html lang="${s.head.lang ?? ""}">`,
    `<meta charset="${s.head.meta.charset ?? ""}">`,
  ].join("\n");

export const headDeclarationsCheck: HandbookCheck = {
  id: "crawl.head-declarations",
  itemIds: ITEMS,
  class: "CRAWL",
  requires: ["pages"],
  run(ctx) {
    const out = createResult(ITEMS);
    const { pages } = ctx.collected;
    if (pages.status !== "ok") return out.build();
    const live = pages.snapshots.filter(indexableHtml);
    if (live.length === 0) {
      for (const id of ITEMS) out.na(id, "no 200 HTML page crawled");
      return out.build();
    }
    const ref = (s: PageSnapshot) =>
      out.evidence("rawHtml", s.url, excerpt(s), s.rawKey);

    const noLang = live.flatMap((s) => {
      const why = langProblem(s);
      return why ? [{ s, why }] : [];
    });
    if (noLang.length > 0)
      out.finding({
        itemIds: ["SUPP-31"],
        severity: "S4",
        title: `Pages without a valid <html lang> (${noLang.length})`,
        detail: noLang
          .slice(0, MAX_ROWS)
          .map(({ s, why }) => `${s.url} — ${why}`)
          .join("\n"),
        fix: 'Set the page language on the <html> tag of the site template, e.g. <html lang="en"> or <html lang="en-GB">. Screen readers, translation and Bing read it.',
        fixability: "FIXABLE",
        effort: "S",
        urls: noLang.map(({ s }) => s.url),
        evidenceRefs: noLang.slice(0, 5).map(({ s }) => ref(s)),
      });
    else
      out.pass(
        "SUPP-31",
        `${live.length} pages declare a valid lang`,
        live.slice(0, 3).map(ref),
      );

    const noCharset = live.filter((s) => !charsetDeclared(s));
    if (noCharset.length > 0)
      out.finding({
        itemIds: ["SUPP-32"],
        severity: "S4",
        title: `Pages that do not declare a character encoding (${noCharset.length})`,
        detail: noCharset
          .slice(0, MAX_ROWS)
          .map(
            (s) =>
              `${s.url} — Content-Type "${s.contentType ?? ""}", no <meta charset>`,
          )
          .join("\n"),
        fix: 'Add <meta charset="utf-8"> as the first tag in <head> of the site template (or send "Content-Type: text/html; charset=utf-8"), so browsers and crawlers do not guess the encoding and garble characters.',
        fixability: "FIXABLE",
        effort: "S",
        urls: noCharset.map((s) => s.url),
        evidenceRefs: noCharset.slice(0, 5).map(ref),
      });
    else
      out.pass(
        "SUPP-32",
        `${live.length} pages declare their encoding`,
        live.slice(0, 3).map(ref),
      );
    return out.build();
  },
};
