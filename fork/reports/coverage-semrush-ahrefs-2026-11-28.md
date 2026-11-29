# Coverage vs Semrush / Ahrefs — WO-B28-001 (run 114, 2026-11-28)

Sources: Semrush issue ids (97) from developer.semrush.com/api/v3/projects/site-audit/ "Issue IDs" → `fork/scripts/lib/semrush-issue-ids.tsv`; Ahrefs names (63 of 170+, help.ahrefs.com collections 87920 / 1539899) → `AHREFS_MAP` in `fork/scripts/lib/external-audit.ts`.

Map tests (`pnpm exec vitest run --root fork/scripts lib/external-audit.test.ts`): every one of the 97 Semrush titles has an entry (all were present already; 4 retired hreflang titles, ids 23–25 / 204, kept for old exports); every `sa()` row names a real upstream code (red on `head-tags (charset)`: no such code → row 115 is now an explicit GAP skip). Proving tests written: `checks/b28-proof-a.test.ts` (Semrush 1–46, 14), `b28-proof-b.test.ts` (101–223, 4), `b28-proof-c.test.ts` (Ahrefs, 26); the other PROVEN rows cite existing tests at the check's entry point.

## Totals

| List                      | PROVEN | GAP (incl. partial) | sa: not in fix list    | SKIP kept | SKIP change                |
| ------------------------- | ------ | ------------------- | ---------------------- | --------- | -------------------------- |
| Semrush 1–46              | 22     | 9                   | 0                      | 6         | 3 (10, 27, 29)             |
| Semrush 101–223 (56 rows) | 21     | 12                  | 4 (104, 115, 117, 212) | 17        | 1 (123 → SUPP-27)          |
| Ahrefs 63                 | 27     | 10                  | 9                      | 10        | 3 pending WO-003 (SUPP-27) |

Open: Semrush 211 (broken external JS / CSS → SUPP-20) has no proof row yet; 4 Ahrefs `ids` rows are unclassified in the pass (44 − 27 − 10 − 3). Both go first in WO-002.

## Finding: `sa()` rows never reach the novice fix list

`fixList.ts` builds the list from handbook report findings only; no handbook code reads upstream site-audit issues (the page only links to "Site Audit results"). Every `sa()` row is therefore a GAP by WO-001's rule. Semrush 104 (multiple H1) is already detected by P4-01 ("2 H1s", proof-b S104) → remap to `ids("P4-01")` in WO-002.

## GAP list for WO-B28-002 (one red test each, then extend the family's check)

| #   | Source rows                                                             | What is missing                                                                                 | Family                            |
| --- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------- |
| 1   | S1, S2, S8, S9, S11; A "links to broken page", 4XX / 5XX page           | P3-13 never opens; P3-08 counts only 404 / 410 targets (5xx, 401, 403 links open nothing)       | redirected-links / crawl-coverage |
| 2   | S4, S209                                                                | Plainly Disallowed / X-Robots-Tag noindex pages are listed only on conflicts                    | hidden-pages                      |
| 3   | S16                                                                     | `RobotsHost.parseWarnings` collected, read by no check                                          | robots-groups                     |
| 4   | S17, A "Format of sitemaps invalid"                                     | invalid child sitemap next to a valid one; `sources[].errors` unread                            | url-inventory                     |
| 5   | S26, S126                                                               | HTTP-only origin / password field on HTTP page not flagged                                      | url-variants                      |
| 6   | S33, A "Redirect loop"                                                  | loop (self or even cycle) ends as 3xx with finalUrl = url → nothing opens                       | redirected-links                  |
| 7   | S39, A multiple title / meta description                                | html-facts keeps only the first canonical / title / description (contract field needed: counts) | canonical-form / head-tags        |
| 8   | S43                                                                     | no per-file sitemap size (50 MB) / URL count (50,000) check                                     | url-inventory                     |
| 9   | S101                                                                    | title ≤ 10 characters (default skip per WO-002: "title length floor")                           | head-tags                         |
| 10  | S114, A "HTML lang invalid", hreflang ↔ lang mismatch                   | `<html lang>` missing / invalid never checked                                                   | hreflang / head-tags              |
| 11  | S115                                                                    | charset not declared (no check anywhere)                                                        | head-tags                         |
| 12  | S117, S212                                                              | word count beyond thin-content / click depth: `sa` only (WO-002 default skip for word count)    | —                                 |
| 13  | S129, S131                                                              | P7-07 never reads `content-encoding`                                                            | cache-policy                      |
| 14  | S133, S134                                                              | JS+CSS total > 2 MB; file count (default skip per WO-002)                                       | lab-performance                   |
| 15  | S210                                                                    | third-party robots.txt never fetched (would need fetches: conflicts with zero-new-fetch rule)   | render-resources                  |
| 16  | S215                                                                    | `<a href>` to an image / file not flagged                                                       | url-inventory                     |
| 17  | S218                                                                    | 403 external = info by design (ADR-031) → proposed skip                                         | outbound-links                    |
| 18  | S221                                                                    | stale Last-Modified not read                                                                    | sitemap-lastmod                   |
| 19  | A empty `<h1></h1>`                                                     | empty H1 passes the one-H1 rule                                                                 | head-tags                         |
| 20  | A canonical HTTPS → HTTP                                                | `canonicalisedDuplicate` drops the scheme; P3-04 stays PASS                                     | canonical-form                    |
| 21  | A hreflang invalid code / one URL two languages / two URLs one language | not detected                                                                                    | hreflang                          |
| 22  | A double slash in URL                                                   | `slugProblems` lacks `//`                                                                       | crawl-coverage                    |

Partial but PROVEN for the main case: S38 (generic "not self-canonical" text, target status not named), S45 (no generic required-field check), S110 (missing alt only through axe), S222 (no semantic-tag ratio).

## Skip changes

- S10 DNS, S27 expired, S29 wrong name: now start-check messages (`verifyWebsite`, B27 WO-002; B28 WO-004 names expired / wrong-name). Reason text to update in WO-002.
- S135 unminified: keep; reason "CWV effect only, measured by P7-09".
- S123 internal nofollow: overridden by SUPP-27 (WO-003); revert phrase "skip internal nofollow".

## WO-B28-002 / WO-004 progress (run 115)

Red outputs: `fork/runs/b28/wo002-<n>-red.txt`, `wo004-red.txt` (local). Decisions: ADR-043, ADR-042.

| GAP / row                                             | Result                                                                                                                                                            |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First items                                           | S211 proof (proof-b); 5 unclassified Ahrefs rows proven (`b28-proof-d.test.ts`); S104 → `ids("P4-01")`                                                            |
| Skip reasons                                          | S10 DNS and S29 wrong name: start check; S42 ciphers: cap note; S135 unminified: "CWV effect only, measured by P7-09"; S218 → skip (403 off-site = info, ADR-031) |
| S27, S28 certificate                                  | `ids("SUPP-28")` (WO-004: sidecar `/tls`, ≤ 14 days S2, below TLS 1.2 S4)                                                                                         |
| #1, #6 (S1, S2, S33; A 4XX / 5XX page, redirect loop) | P3-08 counts 5xx / other 4xx targets and redirect loops (403 / 429 excluded); map → `ids("P3-08", "P3-12")` / `ids("P3-08")`                                      |
| #3 (S16)                                              | SUPP-29 robots.txt unreadable lines; map → `ids("SUPP-29")`                                                                                                       |
| #4 (S17; A sitemap format)                            | P3-12 "Sitemap files that cannot be read"                                                                                                                         |
| #13 (S129, S131)                                      | SUPP-30 text compression from the Lighthouse audit (own host only)                                                                                                |
| #19 (A empty H1)                                      | P4-01 "empty H1"; logo-only H1 reads as its alt                                                                                                                   |
| #22 (A double slash)                                  | P2-12 "double slash"                                                                                                                                              |
| Open for run 116                                      | #2, #5, #7, #8, #10, #11, #16, #18, #20, #21; default skips #9, #12, #14; #15 skip (needs fetches); BadGEO seeds for P3-08 / P3-12 / P4-01 / P2-12 / SUPP-30      |

## WO-B28-002 progress (run 116)

| GAP / row                                | Result                                                                                                                                                         |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BadGEO seeds (run 115 rules)             | `/failing-links.html` (P3-08: loop + 500), `/sitemap-index.xml` → `/sitemap-broken.xml` (P3-12), `/empty-h1.html` (P4-01), `/notes//double-slash.html` (P2-12) |
| #7 (S39; A multiple title / description) | P4-01 / P3-04 from `head.tagCounts`                                                                                                                            |
| #8 (S43)                                 | P3-12 over 50 MB / 50,000 URLs; cut-off sitemaps now read up to the cap (bug fix)                                                                              |
| #10 (S114; A HTML lang invalid)          | SUPP-31; map `ids("P3-24", "SUPP-31")` / `ids("SUPP-31")`                                                                                                      |
| #11 (S115)                               | SUPP-32                                                                                                                                                        |
| #20 (A canonical HTTPS → HTTP)           | P3-04                                                                                                                                                          |
| #21 (A hreflang invalid / duplicates)    | P3-24                                                                                                                                                          |
| #9, #12, #14                             | default skips                                                                                                                                                  |
| #15, #16, #18                            | skip with reason (needs fetches / no ranking effect / page age)                                                                                                |
| #2                                       | by design: plain intentional blocks unlisted; conflicts stay P3-14 / P3-12                                                                                     |
| Open for run 117                         | #5 HTTP-only (fixture decision, ADR-043 addendum §5); S212 click depth (`sa` only)                                                                             |

## WO-B28-002 progress (run 117)

| GAP / row      | Result                                                                                                                                                                                                                                                                              |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #5 (S26, S126) | P3-01 "Site is served over plain HTTP, not HTTPS" (S1); private / loopback hosts (incl. `*.nip.io` private IPs) not judged                                                                                                                                                          |
| #12 S212       | skip: click depth is a handbook heuristic, not enforcement-grade (§0)                                                                                                                                                                                                               |
| WO-B28-002     | done                                                                                                                                                                                                                                                                                |
| WO-B28-003     | SUPP-27: S2 page reached only through nofollow internal links, S3 mixed, S3 indexable page with a nofollow robots rule; noindex / Disallowed / account / cart / search targets exempt; findings list the linking pages. S123 → `ids("SUPP-27")`. BadGEO seed `/nofollow-links.html` |

## WO-B28-090 precision gate, stored part (run 117)

`fork/scripts/rederive.ts` (now passes an empty robots set: no Disallow rule is stored with raw HTML, so robots exemptions are checked live) on the 21 stored runs in `fork/runs/b26/raw/` (goldens + field sites). Outputs `fork/runs/b28/wo090-rederive-*.txt` (local).

| Rule (WO)                                                                                                                                 | Flagged | Live sample                                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SUPP-27 (WO-003)                                                                                                                          | 0       | Only internal nofollow in the data: nwpersonaltraining.com `/757060c92d2a498b` (56 pages), never crawled; live robots.txt `Disallow: /757060c92d2a498b` (bot trap) → exempt, true negative |
| SUPP-31 / SUPP-32, P4-01 multiple title / description / empty H1, P3-04 multiple / HTTP canonical, P3-24 hreflang values (WO-002 run 116) | 0       | none to open; every stored page has `<html lang>` with a valid code                                                                                                                        |
| P3-01 HTTP-only (WO-002 #5)                                                                                                               | n/a     | needs the variants probes (not stored as raw HTML); every golden is HTTPS                                                                                                                  |

Open for the exit: latest in-app field runs (antiquecandleco.com), fetch count / time on the goldens vs `b27r113`, live certificate smoke, sidecar BadGEO run (P8-02 on `/no-lang.html`), grade-spread, `fork/reports/B28.md`, tag.

## WO-B28-090 exit (run 118)

Live sample on the in-app antiquecandleco.com run and the eight goldens: 3 false readings (P3-08 off-site 302 read as a loop, SUPP-30 one-run Lighthouse gaps, P2-12 percent-escape "uppercase") and 2 contract breaks (P4-01 S3 and SUPP-27 S2 without a severity reason, SUPP-27 PASS without evidence), all fixed with a red test each (ADR-043 addendum §8). Last 5 Ahrefs `sa()` rows remapped or skipped (§9). Final tally and sample table: `fork/reports/B28.md` § WO-B28-090. No GAP open.
