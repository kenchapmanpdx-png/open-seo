import { sort } from "remeda";
import type { HandbookCheck } from "@/server/features/handbook/contracts/check";
import { createResult, normalizeUrl, originUrl, parseUrl } from "./support";

/**
 * SUPP-30 (WO-B28-002 #13, Semrush 129 / 131): the site's own HTML, JS and
 * CSS files served without gzip / brotli, read from the Lighthouse
 * `uses-text-compression` audit of the pages Lighthouse already measured (no
 * new fetch; Chromium always asks for compression). A server setting, so
 * one finding for the whole site; third-party files are counted, not
 * flagged (the site cannot change them). A server setting repeats, so a
 * file counts when it is a measured page's own document or is flagged on
 * two or more runs; a subresource flagged on one run only is a Lighthouse
 * record gap (B28 exit: Shopify pixel / Shop Pay iframe files, each on 1 of
 * 26 runs, served gzip live) and is only counted in the note.
 */
const ITEMS = ["SUPP-30"];
const MAX_ROWS = 20;

export const textCompressionCheck: HandbookCheck = {
  id: "perf.text-compression",
  itemIds: ITEMS,
  class: "PERF",
  requires: ["lighthouse"],
  run(ctx) {
    const out = createResult(ITEMS);
    const { lighthouse } = ctx.collected;
    if (lighthouse.status !== "ok") return out.build();
    const read = lighthouse.pages.filter((p) => p.uncompressed !== undefined);
    if (read.length === 0) {
      out.na("SUPP-30", "no Lighthouse report carries the compression audit");
      return out.build();
    }
    const site = originUrl(ctx.origin).hostname.replace(/^www\./, "");
    const own = (url: string) => {
      const host = parseUrl(url)?.hostname ?? "";
      return host === site || host.endsWith(`.${site}`);
    };
    const files = new Map<
      string,
      { wastedBytes: number; pages: Set<string>; document: boolean }
    >();
    let thirdParty = 0;
    for (const page of read) {
      for (const item of page.uncompressed ?? []) {
        if (!own(item.url)) {
          thirdParty += 1;
          continue;
        }
        const entry = files.get(item.url) ?? {
          wastedBytes: item.wastedBytes,
          pages: new Set<string>(),
          document: false,
        };
        entry.pages.add(page.url);
        if (normalizeUrl(item.url) === normalizeUrl(page.url))
          entry.document = true;
        files.set(item.url, entry);
      }
    }
    const oneOff = [...files].filter(
      ([, f]) => !f.document && f.pages.size < 2,
    );
    for (const [url] of oneOff) files.delete(url);
    const note = `${read.length} Lighthouse run(s) read; ${thirdParty} third-party file(s) uncompressed (not the site's to fix)${oneOff.length > 0 ? `; ${oneOff.length} own file(s) flagged on one run only (not repeated, not counted)` : ""}`;
    const first = read[0];
    const ref = out.evidence(
      "lighthouse",
      first.url,
      `${note}\n${[...files].map(([u, f]) => `${u} — ${Math.round(f.wastedBytes / 1024)} KB to save`).join("\n")}`,
      first.storageKey,
    );
    if (files.size === 0) {
      out.pass("SUPP-30", note, [ref]);
      return out.build();
    }
    const rows = sort(
      [...files],
      (a, b) => b[1].wastedBytes - a[1].wastedBytes,
    );
    out.finding({
      itemIds: ["SUPP-30"],
      severity: "S3",
      title: `Text files served without compression (${files.size})`,
      detail: `${rows
        .slice(0, MAX_ROWS)
        .map(
          ([u, f]) =>
            `${u} — ${Math.round(f.wastedBytes / 1024)} KB to save (on ${f.pages.size} measured page${f.pages.size === 1 ? "" : "s"})`,
        )
        .join("\n")}\n${note}`,
      fix: "Turn on gzip or brotli compression for HTML, CSS and JavaScript in the server, host or CDN settings (one setting covers every page).",
      fixability: "FIXABLE",
      effort: "S",
      urls: rows.slice(0, MAX_ROWS).map(([u]) => u),
      evidenceRefs: [ref],
    });
    return out.build();
  },
};
