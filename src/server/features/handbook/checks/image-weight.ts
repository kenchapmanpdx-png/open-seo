import { sort } from "remeda";
import type { HandbookCheck } from "@/server/features/handbook/contracts/check";
import type { PageSnapshot } from "@/server/features/handbook/contracts/collectors";
import { imageUrl } from "@/server/features/handbook/engine/page-images";
import { createResult, normalizeUrl, originUrl, parseUrl } from "./support";

/**
 * Image weight from render requests (P2-05, FULL-READ §3.7). Each image the
 * rendered page loads (after scrolling, so lazy images below the first screen
 * count) is sized by its transfer bytes (else the engine's media size probe).
 * Oversized (WO-B30-006): the site's own image over 100 KB — served from the
 * site's host, one of its subdomains, or the platform CDN that holds the
 * site's uploads. Third-party images are not judged by size. The markup
 * `width`×`height` budget (2× density, ≈ 0.5 byte per pixel) is named when the
 * image is over twice it. Pages whose images add up to > 3 MB are named too.
 * Total page weight (all resource types, > 5 MB) stays in `perf.page-weight`.
 */
const ITEMS = ["P2-05"];

/** Own image line (WO-B30-006; Screaming Frog "Images: Over 100 kB"). */
const OWN_IMAGE_BYTES = 100_000;
const PAGE_IMAGE_BYTES = 3_000_000;
const MAX_LIST = 10;
/** Platform CDNs that serve a site's own uploads (Shopify, Squarespace, Wix, Jetpack, Webflow). */
const PLATFORM_IMAGE_CDN =
  /^(cdn\.shopify\.com|images\.squarespace-cdn\.com|static\.wixstatic\.com|i[0-3]\.wp\.com|[\w-]+\.website-files\.com)$/i;

const kb = (bytes: number) => `${Math.round(bytes / 1000)} KB`;

/** Byte budget from markup width/height: 2× density at ~0.5 byte per pixel. */
function budget(snap: PageSnapshot | undefined, url: string): number | null {
  const img = snap?.images.find((i) => {
    const src = imageUrl(i);
    return src !== null && normalizeUrl(src) === normalizeUrl(url);
  });
  const w = Number.parseInt(img?.width ?? "", 10);
  const h = Number.parseInt(img?.height ?? "", 10);
  if (!(w > 0 && h > 0)) return null;
  return 2 * w * 2 * h * 0.5;
}

export const imageWeightCheck: HandbookCheck = {
  id: "perf.image-weight",
  itemIds: ITEMS,
  class: "PERF",
  requires: ["pages"],
  run(ctx) {
    const out = createResult(ITEMS);
    const { pages, render } = ctx.collected;
    if (render.status !== "ok") return out.build();
    const snaps = new Map(
      (pages.status === "ok" ? pages.snapshots : []).map((s) => [
        normalizeUrl(s.url),
        s,
      ]),
    );
    const site = originUrl(ctx.origin).hostname.replace(/^www\./, "");
    const own = (url: string) => {
      const host = parseUrl(url)?.hostname ?? "";
      return (
        host === site ||
        host.endsWith(`.${site}`) ||
        PLATFORM_IMAGE_CDN.test(host)
      );
    };
    const mediaBytes = new Map(
      (render.mediaSizes ?? []).map((m) => [m.url, m.bytes]),
    );

    type Image = {
      page: string;
      key: string;
      url: string;
      bytes: number;
      why: string;
    };
    const oversized: Image[] = [];
    const heavyPages: Array<{
      page: string;
      key: string;
      bytes: number;
      count: number;
    }> = [];
    for (const page of render.pages) {
      const snap = snaps.get(normalizeUrl(page.url));
      let total = 0;
      let count = 0;
      for (const q of page.js.requests) {
        if (q.resourceType !== "image") continue;
        const bytes = q.transferBytes ?? mediaBytes.get(q.url) ?? null;
        if (bytes === null) continue;
        total += bytes;
        count += 1;
        if (bytes <= OWN_IMAGE_BYTES || !own(q.url)) continue;
        const limit = budget(snap, q.url);
        oversized.push({
          page: page.url,
          key: page.js.renderedKey,
          url: q.url,
          bytes,
          why:
            limit !== null && bytes > 2 * limit
              ? `> 100 KB; > 2× its ${kb(limit)} width×height budget`
              : "> 100 KB",
        });
      }
      if (total > PAGE_IMAGE_BYTES)
        heavyPages.push({
          page: page.url,
          key: page.js.renderedKey,
          bytes: total,
          count,
        });
    }

    if (render.pages.length === 0) {
      out.na("P2-05", "no rendered page");
      return out.build();
    }
    if (oversized.length === 0 && heavyPages.length === 0) {
      out.pass(
        "P2-05",
        `${render.pages.length} rendered page(s): no own image over 100 KB, no page with > 3 MB of images`,
        render.pages
          .slice(0, 5)
          .map((page) =>
            out.evidence(
              "renderedDom",
              page.url,
              "no own image over 100 KB; under 3 MB of images",
              page.js.renderedKey,
            ),
          ),
      );
      return out.build();
    }
    // One line per image, largest first (B30 exit: a hero repeated on every
    // page must not push a smaller oversized image out of the list).
    const byImage = new Map<string, Image & { pages: string[] }>();
    for (const i of oversized) {
      const seen = byImage.get(i.url);
      if (seen) seen.pages.push(i.page);
      else byImage.set(i.url, { ...i, pages: [i.page] });
    }
    const top = sort([...byImage.values()], (a, b) => b.bytes - a.bytes)
      .slice(0, MAX_LIST)
      .map((i) => ({
        ...i,
        where:
          i.pages.length === 1
            ? i.page
            : `${i.pages.length} pages, e.g. ${i.pages.slice(0, 3).join(", ")}`,
      }));
    const pageLines = heavyPages.map(
      (p) => `${p.page} — ${kb(p.bytes)} of images over ${p.count} requests`,
    );
    out.finding({
      itemIds: ["P2-05"],
      severity: "S3",
      title: "Oversized images",
      detail: [
        ...top.map((i) => `${i.url} — ${kb(i.bytes)} (${i.why}) on ${i.where}`),
        ...pageLines,
      ].join("\n"),
      fix: "Export photos at about 2× their largest display width, serve WebP/AVIF through srcset with width/height attributes, and lazy-load images below the first screen.",
      fixability: "FIXABLE",
      effort: "M",
      urls: [...new Set([...oversized, ...heavyPages].map((i) => i.page))],
      evidenceRefs: [
        ...top.map((i) =>
          out.evidence(
            "renderedDom",
            i.page,
            `${kb(i.bytes)} image ${i.url} (${i.why})`,
            i.key,
          ),
        ),
        ...heavyPages
          .slice(0, MAX_LIST)
          .map((p) =>
            out.evidence(
              "renderedDom",
              p.page,
              `${kb(p.bytes)} of images over ${p.count} requests`,
              p.key,
            ),
          ),
      ],
    });
    return out.build();
  },
};
