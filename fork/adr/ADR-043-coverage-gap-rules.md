# ADR-043: B28 coverage gaps closed from data the run already holds

- Status: accepted (B28 run 115, WO-B28-002 part 1; addendum run 116, part 2).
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

## Addendum (run 116, WO-B28-002 part 2)

Contracts (additive, optional, not K3; `CONTRACTS_VERSION` 1.12.0 kept, as ADR-039): `PageSnapshot.head.tagCounts` (`<title>` tags outside SVG, meta description tags, distinct canonical URLs); `SitemapData.sources[].bytes` (Content-Length, else bytes read), `.urlCount` (`<url>` entries), `.truncated` (body cut at the fetch cap). `<meta charset>` is kept as `head.meta.charset` (no type change). `AiAddressedText` moved to `contracts/ai-addressed.ts` (re-exported; max-lines).

1. Handbook items extended (scored):
   - P4-01: more than one `<title>` (SVG titles not counted) or meta description tag, S3.
   - P3-04: more than one distinct canonical URL, S3 (Google ignores them all, as if none, ADR-038); an HTTPS page whose canonical is the HTTP URL is never a "canonicalised duplicate" and is named in the not-self-canonical row.
   - P3-24: hreflang value not a language code (`en_US`, region `UK`), one URL under two languages, two URLs for one language.
   - P3-12: a sitemap file over 50 MB (Content-Length) or 50,000 `<url>` entries joins "Sitemap files that cannot be read".
2. Fix found on the way: a sitemap past the 2 MB fetch cap failed XML parsing, so all its URLs were dropped and (since run 115) it was reported unreadable. Its `<loc>` values up to the cap are now read and it is not reported.
3. New SUPP items (unscored): SUPP-31 `<html lang>` missing or not a language code; SUPP-32 no charset in the Content-Type header, `<meta charset>` or http-equiv.
4. Skips (map rows, reasons in `SEMRUSH_MAP`): title length floor, word-count floor, JS / CSS file count (WO defaults); third-party robots.txt (needs fetches); links to images / files (no ranking effect); page age ("Outdated content"). Plain intentional Disallow / noindex pages stay unlisted; conflicts stay P3-14 / P3-12.
5. Open: #5 HTTP-only site. The obvious rule ("canonical origin is http:") also fires on the HTTP-served BadGEO / GoodGEO fixtures; it needs either a fixture exemption or HTTPS fixtures (decide next run). Password field on HTTP: no form-field facts in the raw crawl.

## Addendum (run 117, WO-B28-002 last items)

6. #5 HTTP-only site, decided: P3-01 (scored, S1) opens when the run origin and the home canonical are both `http:` on a public host. Fixture exemption over HTTPS fixtures (the conservative, reversible choice: no fixture server or certificate change; it can only suppress, never add, a reading): a loopback / private host is never judged, also behind a wildcard-DNS name that embeds a private IPv4 (`127.0.0.1.nip.io`, the BadGEO / GoodGEO host). A loopback host can never get a public certificate, so it carries no HTTP-only meaning. No BadGEO seed is possible (exempt by design); the true and false case are tested at the check entry point. S126 "Non-secure pages" stays `ids("P3-01")`: on an HTTP-only site this finding covers it; form-field facts are still not collected.
7. #12 S212 "Page crawl depth": `sa("deep-page")` → `skip`. Handbook v4.6 §0 names "click depth ≤ 3" a heuristic that is "not enforcement-grade", and §41 has no item for it.

Revert phrases (run 117): "HTTPS fixtures" (serve the fixtures over TLS and drop the private-host exemption); "add click depth" (SUPP item, S4 info, from the crawl link graph).

Revert phrases: "no duplicate head-tag rule" (drop the P4-01 / P3-04 count rows); "hreflang values not checked" (drop the P3-24 value reasons); "no sitemap size rule".

## Addendum (run 118, WO-B28-090 precision gate)

8. Precision fixes from the live sample (antiquecandleco.com in-app run, eight goldens):
   - P3-08: a 3xx target is a redirect loop only when hops were followed (`redirectChain` non-empty). A bare 3xx means the fetch stopped at a redirect it does not follow (off the site or not crawlable), e.g. Shopify `/account` → account subdomain. Probed targets carry no chain, so a probed 3xx is never a loop (can only suppress).
   - SUPP-30: a file counts when it is a measured page's own document or is flagged on two or more Lighthouse runs. A subresource flagged on one run only is a record gap (Shopify pixel / Shop Pay iframe files, each on 1 of 26 runs, served gzip live) and is named in the note only.
   - P2-12: percent-escape hex digits are not uppercase slug letters.
   - K1 contract: rows that differ from their item's default severity carry a `severityReason` (P4-01 S3 duplicate head tags, SUPP-27 S2 only-nofollow, SUPP-28 S4 old protocol); SUPP-27 PASS carries evidence. A contract break drops the whole check, so these hid SUPP-27 on every run and `crawl.head-tags` on bluetreefunding.com.
9. The last 5 Ahrefs `sa()` rows: "404 page" / "500 page" → `ids("P3-08", "P3-12")` (as Semrush 4XX / 5XX); "403 Forbidden", "Noindex page", "Page has no outgoing links" → skip with reason.

Revert phrases (run 118): "probe loops count" (call a probed or bare 3xx a loop again); "one Lighthouse run is enough" (count one-run SUPP-30 files).
