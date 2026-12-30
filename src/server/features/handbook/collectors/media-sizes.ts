import type {
  CollectorContext,
  PageSnapshot,
} from "@/server/features/handbook/contracts/collectors";
import { imageUrl, isOwnImage } from "../engine/page-images";
import type { RenderData } from "@/server/features/handbook/contracts/render-data";
import { pastDeadline } from "./limiter";
import { pageWeight } from "./sidecar-effects";

/**
 * Media sizes without downloading bodies (FULL-READ §3.12): one HEAD per
 * unique media URL seen on rendered pages (video / audio the sidecar
 * aborted first, then images with no transfer size), cap 200, through
 * `ctx.fetchOffsite` (SSRF policy; media often sits on a CDN host). Size =
 * `Content-Length` of a 2xx HEAD, else the total of a `GET` with
 * `Range: bytes=0-0` (206 `Content-Range: bytes 0-0/<total>`; SafeFetch does
 * not read a body the server sends whole); anything else is `unknown` and
 * noted.
 * Each page's `pageWeightBytes` then adds the declared size of media that
 * loads with it (contract: Σ transferBytes + loading media).
 * WO-B31-010: the site's own `<img>` on crawled pages the render did not
 * read are sized the same way (deduplicated, cap 100), so P2-05 can name an
 * oversized image that sits only on an unrendered page.
 */
const MAX_URLS = 200;
const MAX_UNRENDERED_IMAGES = 100;
const WORKERS = 4;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

type MediaSize = NonNullable<RenderData["mediaSizes"]>[number];
type Request = RenderData["pages"][number]["js"]["requests"][number];

const isMedia = (q: Request) =>
  q.aborted === "media" || q.resourceType === "media";

function targets(render: RenderData): string[] {
  const media = new Set<string>();
  const images = new Set<string>();
  for (const page of render.pages)
    for (const q of page.js.requests) {
      if (!/^https?:/i.test(q.url)) continue;
      if (isMedia(q)) media.add(q.url);
      else if (q.resourceType === "image" && q.transferBytes == null)
        images.add(q.url);
    }
  return [...media, ...[...images].filter((u) => !media.has(u))];
}

const header = (
  headers: ReadonlyArray<readonly [string, string]>,
  name: string,
) => headers.find(([k]) => k === name)?.[1];

async function probe(ctx: CollectorContext, url: string): Promise<MediaSize> {
  if (pastDeadline(ctx)) return { url, bytes: null, method: "unknown" };
  try {
    const head = await ctx.fetchOffsite(url, {
      method: "HEAD",
      userAgent: BROWSER_UA,
    });
    const length = Number.parseInt(
      header(head.headers, "content-length") ?? "",
      10,
    );
    if (head.status >= 200 && head.status < 300 && length >= 0)
      return { url, bytes: length, method: "head" };
    const ranged = await ctx.fetchOffsite(url, {
      userAgent: BROWSER_UA,
      headers: { range: "bytes=0-0" },
    });
    const total = /\/(\d+)\s*$/.exec(
      header(ranged.headers, "content-range") ?? "",
    )?.[1];
    if (ranged.status === 206 && total)
      return { url, bytes: Number(total), method: "range" };
    ctx.log("handbook.media_size.unknown", {
      url,
      status: head.status,
      rangeStatus: ranged.status,
    });
  } catch (error) {
    ctx.log("handbook.media_size.unknown", { url, error: String(error) });
  }
  return { url, bytes: null, method: "unknown" };
}

export async function probeMediaSizes(
  ctx: CollectorContext,
  urls: readonly string[],
): Promise<MediaSize[]> {
  const picked = [...new Set(urls)].slice(0, MAX_URLS);
  if (urls.length > picked.length)
    ctx.log("handbook.media_size.capped", {
      found: new Set(urls).size,
      probed: picked.length,
    });
  const out: MediaSize[] = Array.from({ length: picked.length });
  let cursor = 0;
  const worker = async () => {
    while (cursor < picked.length) {
      const i = cursor++;
      out[i] = await probe(ctx, picked[i]);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  return out;
}

/** Own `<img>` URLs on crawled pages the render did not read (WO-B31-010). */
function unrenderedImages(
  origin: string,
  render: RenderData,
  snapshots: ReadonlyArray<Pick<PageSnapshot, "url" | "images">>,
): string[] {
  const rendered = new Set(render.pages.map((p) => p.url));
  const seen = new Set(
    render.pages.flatMap((p) => p.js.requests.map((q) => q.url)),
  );
  const out = new Set<string>();
  for (const snap of snapshots) {
    if (rendered.has(snap.url)) continue;
    for (const img of snap.images) {
      const src = imageUrl(img);
      if (src && !seen.has(src) && isOwnImage(origin, src)) out.add(src);
    }
  }
  return [...out].slice(0, MAX_UNRENDERED_IMAGES);
}

/**
 * Render data with `mediaSizes` and media bytes added to page weight. Runs
 * after every render batch, so it must give the same result however often it
 * runs: `known` sizes (earlier batches) are not probed again (a size nobody
 * could tell is asked again), and a page's
 * weight is recomputed from its own requests, never added to the last result.
 */
export async function withMediaSizes(
  ctx: CollectorContext,
  render: RenderData,
  snapshots: ReadonlyArray<Pick<PageSnapshot, "url" | "images">> = [],
  earlier: ReadonlyArray<MediaSize> = [],
): Promise<RenderData> {
  const known = earlier.filter((m) => m.bytes !== null);
  const sized = new Set(known.map((m) => m.url));
  const fresh = [
    ...targets(render),
    ...unrenderedImages(ctx.origin, render, snapshots),
  ].filter((u) => !sized.has(u));
  const mediaSizes = [
    ...known,
    ...(fresh.length > 0 ? await probeMediaSizes(ctx, fresh) : []),
  ];
  const bytes = new Map(mediaSizes.map((m) => [m.url, m.bytes]));
  return {
    ...render,
    mediaSizes,
    pages: render.pages.map((page) => {
      const media = new Set(
        page.js.requests
          .filter((q) => isMedia(q) && q.transferBytes == null)
          .map((q) => q.url),
      );
      const extra = [...media].reduce((sum, u) => sum + (bytes.get(u) ?? 0), 0);
      if (extra === 0) return page;
      const pageWeightBytes = pageWeight(page.js.requests) + extra;
      return { ...page, js: { ...page.js, pageWeightBytes } };
    }),
  };
}
