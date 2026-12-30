import type { CoverageGap, CrawlScope, UnreadCoverage } from "./exports";

/** Crawl coverage (ADR-018): read < discovered when the page cap applied. 1.5.0 */
export type Coverage = {
  discovered: number;
  read: number;
  capped: boolean;
  /** URLs the crawl saw and the run did not read, classified (ACCURACY #0). 1.9.0 */
  unread?: UnreadCoverage;
  /** The site refused the full app name; pages were read with the short one (WO-B27-001). Additive, not K3; 1.11.0 kept (ADR-039) */
  shortName?: true;
  /** Page limit, scope and unread sitemap URLs (WO-B27-003 / 004). Additive, not K3; 1.11.0 kept (ADR-040) */
  scope?: CrawlScope;
  /** Live pages the render did not read, with the reason (WO-B27-090). Additive, not K3; 1.11.0 kept (ADR-041) */
  unrendered?: ReadonlyArray<{ url: string; reason: string }>;
  /** Counts the render pass added so far; the next batch replaces them (each batch sees every render-only link). */
  renderPass?: { unread: number; skipped: number };
  /** SUPP-20 resource URLs found vs checked when the 300 cap was hit (WO-B31-012). Additive, not K3; 1.14.0 (ADR-045) */
  resourcesCap?: { found: number; checked: number };
  /** What the run set out to check and could not. Additive, not K3; 1.15.0 (ADR-046) */
  gaps?: readonly CoverageGap[];
};
