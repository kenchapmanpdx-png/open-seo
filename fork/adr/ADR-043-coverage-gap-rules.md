# ADR-043: B28 coverage gaps closed from data the run already holds

- Status: accepted (B28 run 115, WO-B28-002 part 1). More GAPs follow in run 116.
- Contracts: additive optional `LighthouseData.pages[].uncompressed` (Lighthouse `uses-text-compression` items). Additive, not K3 (the sidecar response is unchanged): `CONTRACTS_VERSION` 1.12.0 kept, as ADR-039.

## Context

WO-B28-001 listed 22 Semrush / Ahrefs issues the app missed (`fork/reports/coverage-semrush-ahrefs-2026-11-28.md`). The batch rules: no new fetch, deterministic, extend the family's check, and a rule the handbook lacks is an unscored SUPP item.

## Decision

1. **Handbook items extended** (scored; grade Δ possible, listed in the B28 report):
   - P3-08: an internal link target that answers 5xx / other 4xx, or stops on a 3xx at its own URL (redirect loop), is a bad target next to redirected and retired ones. 403 and 429 are left out (a block or a rate limit, not a broken page).
   - P3-12: a sitemap file beside a readable one that is not XML, has neither root, or answers an error. Declared non-200 stays P3-19; no answer (0) and 429 are not counted.
   - P4-01: an empty `<h1>` (no text, no image alt). A text-less `<h1>` takes its images' alt text, as Google reads it.
   - P2-12: a double slash in the path breaks the slug rules.
2. **New SUPP items** (unscored, ADR-020):
   - SUPP-29: robots.txt lines a crawler skips (no colon, Allow / Disallow before any User-agent, unknown directive; Yandex `clean-param` / `request-rate` / `visit-time` excepted).
   - SUPP-30: the site's own HTML / CSS / JS served without compression, from the Lighthouse audit of pages already measured; third-party files counted only. P7-07 is a caching item, so compression is not added to it.
3. SUPP-27 stays reserved for WO-B28-003 (internal nofollow).

## Alternatives

- Read `content-encoding` from the crawl headers: whether the runtime sends `Accept-Encoding` differs (Workers vs Node), so an uncompressed reading would not be black or white; Chromium always asks.
- Count 403 links in P3-08: per-path bot blocks would read as broken pages.

## Revert phrases

- "403 links are broken" → count 403 in P3-08.
- "compression in P7-07" → move SUPP-30 into P7-07 (scored).
- "no empty-H1 rule" → drop the P4-01 empty-H1 reason.
