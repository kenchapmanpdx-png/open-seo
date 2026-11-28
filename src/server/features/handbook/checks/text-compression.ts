import { sort } from "remeda";
import type { HandbookCheck } from "@/server/features/handbook/contracts/check";
import { createResult, originUrl, parseUrl } from "./support";

/**
 * SUPP-30 (WO-B28-002 #13, Semrush 129 / 131): the site's own HTML, JS and
 * CSS files served without gzip / brotli, read from the Lighthouse
 * `uses-text-compression` audit of the pages Lighthouse already measured (no
 * new fetch; Chromium always asks for compression). A server setting, so
 * one finding for the whole site; third-party files are counted, not
 * flagged (the site cannot change them).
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
      { wastedBytes: number; pages: Set<string> }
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
        };
        entry.pages.add(page.url);
        files.set(item.url, entry);
      }
    }
    const note = `${read.length} Lighthouse run(s) read; ${thirdParty} third-party file(s) uncompressed (not the site's to fix)`;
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
