import type { HandbookCheck } from "@/server/features/handbook/contracts/check";
import type { VariantsData } from "@/server/features/handbook/contracts/collectors";
import { createResult } from "./support";

/**
 * SUPP-33 (WO-B31-013): the same URL serves different HTML by device and the
 * cache is not told. The variants collector fetches `/` and up to 2 template
 * samples with a unique query string as the Handbook agent and as a
 * smartphone browser; when the same-host `<a href>` sets differ and the
 * plain URL's `Vary` lacks `User-Agent`, a shared cache serves whichever copy
 * came first to every client, Googlebot Smartphone included (Google Search
 * Central, mobile-first indexing: dynamic serving relies on
 * `Vary: User-Agent`). A failed probe or matching sets open nothing.
 * Revert phrase "no device probe".
 */
const ITEMS = ["SUPP-33"];

type Device = NonNullable<VariantsData["device"]>[number];

const line = (d: Device) =>
  `${d.url} — smartphone ${d.mobileLinks ?? "?"} links, desktop ${d.desktopLinks ?? "?"}; Vary: ${d.vary ?? "(none)"}`;

export const deviceVaryCheck: HandbookCheck = {
  id: "supp.device-vary",
  itemIds: ITEMS,
  class: "CRAWL",
  requires: ["variants"],
  run(ctx) {
    const out = createResult(ITEMS);
    const { variants } = ctx.collected;
    const device = variants.status === "ok" ? (variants.device ?? []) : [];
    if (device.length === 0) {
      out.na("SUPP-33", "no device probe");
      return out.build();
    }
    const split = device.filter(
      (d) =>
        d.desktopLinks !== null &&
        d.mobileLinks !== null &&
        d.differing.length > 0 &&
        !/\buser-agent\b/i.test(d.vary ?? ""),
    );
    if (split.length === 0) {
      out.pass(
        "SUPP-33",
        `${device.length} URL(s) probed as desktop and smartphone: same links, or Vary names User-Agent`,
        device.map((d) => out.evidence("header", d.url, line(d), null)),
      );
      return out.build();
    }
    out.finding({
      itemIds: ITEMS,
      severity: "S3",
      title: "Different HTML by device, cache not told (no Vary: User-Agent)",
      detail: split
        .map(
          (d) =>
            `${line(d)}\n  in one copy only: ${d.differing.slice(0, 10).join(", ")}`,
        )
        .join("\n"),
      fix: "Serve the same HTML to every device (responsive design), or send `Vary: User-Agent` on these URLs so caches and CDNs keep a desktop and a smartphone copy apart.",
      fixability: "FIXABLE",
      effort: "S",
      urls: split.map((d) => d.url),
      evidenceRefs: split.map((d) =>
        out.evidence("header", d.url, line(d), null),
      ),
    });
    return out.build();
  },
};
