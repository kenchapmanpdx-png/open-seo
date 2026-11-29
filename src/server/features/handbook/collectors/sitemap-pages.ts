import { normalize } from "./crawl-fetch";
import { robotsAllowed } from "./crawl-robots";
import type { CollectedData } from "@/server/features/handbook/contracts/collectors";

/**
 * WO-B29-003: the sitemap pages a run can read: distinct robots-allowed
 * `<loc>` values after the crawl's own normalisation (no fragment, no asset
 * files). Check a site's census and the run's scope count both use it, so
 * the count shown before the run is the count the run page states.
 */
export function sitemapPageUrls(collected: Partial<CollectedData>): string[] {
  if (collected.sitemap?.status !== "ok") return [];
  const out = new Set<string>();
  for (const { loc } of collected.sitemap.urls) {
    const url = normalize(loc);
    if (url && robotsAllowed(collected, url)) out.add(url);
  }
  return [...out];
}
