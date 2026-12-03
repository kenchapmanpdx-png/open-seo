# Field report: apexhm.com, B30 exit rerun (2026-12-01)

Site: apexhm.com (WordPress, LeadPops template; unaffiliated: read only, normal pacing, no contact).
Before: run `hb-6e24de68-08a7-478b-a350-ec67087eecad` (build `handbook-v3.17.1`): 38 pages, 59 findings, F.
After: audit `ea597016-a438-43da-bc2b-212712cbc544`, run `hb-ea597016-…`, Check a site → Quick (50 pages, the site has 38 – 39), full check on, app at `a6cfba98` (B30 run 120 code). Harness PASS: audit 39 / 50, Handbook completed, grade F, findings db / list / page 59 / 59 / 59, not provisional, LLM $0.25, 9 min.
Screaming Frog 23.1 export read in place (`seo-app-exchange/issues_reports/`, not copied).

## Batch checks (addendum §3.1)

| Check                                    | Result                                                                                                                                                                                                                                                                          | Verdict |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| P4-11 false reading gone (WO-001)        | "Indexable pages without max-image-preview:large" 12 pages → 0                                                                                                                                                                                                                  | TRUE    |
| P5-13 false reading gone (WO-002)        | "Outbound links are dead" 29 pages → gone; info line: `https://www.linkedin.com/in/jaxon-lodge-68151b9/ — browser gets 999`, Facebook 400                                                                                                                                       | TRUE    |
| www → 302 still reported                 | P3-01 S1: `http://www.apexhm.com/` and `https://www.apexhm.com/` — 302 (temporary) hop                                                                                                                                                                                          | TRUE    |
| empty `tel:` on /contact/ still reported | "Malformed link URLs": `https://apexhm.com/contact/ — tel: (tel without digits)`; also in the no-anchor-text and accessible-name findings                                                                                                                                       | TRUE    |
| H1 missing still reported                | P4-01 S2: 18 pages with 0 H1s (same 18 as the old run; Frog 19)                                                                                                                                                                                                                 | TRUE    |
| 0 `<main>` still reported                | P4-08 S2: "0 <main> elements" on every page                                                                                                                                                                                                                                     | TRUE    |
| P3-10 opens for /funnels/ (WO-003)       | P3-10 S3 "Unknown URLs in a noindex section do not return 404": `/funnels/handbook-probe-…-not-found` answers 200. Live: `/funnels/b30-check-not-found` 200, `/b30-check-not-found` 404, funnel pages carry `noindex, nofollow` (so S3). The section had 9 crawled pages (≥ 2). | TRUE    |
| WO-005 (failure kind)                    | No outbound link without an answer on this site; no NXDOMAIN. Nothing new to check live                                                                                                                                                                                         | n/a     |
| WO-006 (own images > 100 KB)             | P2-05 S3 opened for `Main-pic-large-1.jpg` (live 185 382 bytes) on 27 pages. Frog's two own images: `mortgage-application-389x260.png` (live 136 916 bytes, /apply-online/) and `Untitled-2.jpg` (live 182 318 bytes, /team-member/karley-constantineau/) were not named        | PARTIAL |

### WO-006 follow-up (fixed this run)

- `mortgage-application-389x260.png`: a direct sidecar render of /apply-online/ measures it at 137 216 bytes, so the run counted it. The finding listed one line per image × page, largest first, 10 lines: the 186 KB hero on 27 pages filled the list. Red test `fork/runs/b30/wo090-p205-red.txt`; fix in `image-weight.ts`: one line per image with its page count (commit `89509f2b`). Revert phrase: "one line per page".
- `Untitled-2.jpg`: only on `/team-member/karley-constantineau/`; P2-05 reads rendered pages only and the render stage samples templates, so that page was not measured. Open row (render sampling, not a B30 change): a fetch-time size probe for own `<img>` on unrendered pages would close it.
- `Main-pic-large-1.jpg` is not in Frog's list although it is 185 KB live and on 27 pages: an app-only true reading.

## Screaming Frog import (WO-004)

`import-external-audit.ts issues_overview_report.csv --report <run findings>` → `fork/runs/b30/apexhm-frog-import.md`: 33 issue types · Handbook missed 0 · no Handbook item 11 (all intentional skips: NoODP, H2 duplicate / missing / multiple, image title, low content, noindex / nofollow directives, OG / X duplicate descriptions, URL parameters) · Handbook only 42.

## Other changes vs the old run

- Pages read 38 → 37 (audit 39 → 38): the upstream crawler did not reach `/funnels/jlodge-purchase-…` and `/funnels/jlodge-refinance-…` this time and found `/funnels/jlodge-arm-…` instead (all three linked from the live home page). Crawl order variance in the upstream crawler; B30 changed no crawl code. Counts that follow page count dropped by 1 (P4-08, P4-12, P7-02…P7-05, P8-01, P8-04).
  - Corrected 2026-12-02 (chat): not crawl order, and `jlodge-arm` is linked only from `/adjustable-rate-mortgage/`. The site sends funnel links as `href` to smartphone user agents and as `data-src` lightbox links (no crawlable `href`) to every other agent, behind a Varnish cache that does not vary by User-Agent; a run reads only the funnels linked from pages cached as the smartphone copy at crawl time (2026-11-28: `/`; 2026-12-01: `/adjustable-rate-mortgage/`). The site has 19 funnels (the runs read 9 and 8) and 25 pages listed only in `/sitemap_index.xml` (robots.txt points to a 404 sitemap) that no run read: 73 pages, 37–38 read. Fix: B31 WO-001, WO-013.
- P5-04 (LLM) 4 → 6 pages; it now names the `{STATE ABB}` placeholder (§3.2: TRUE).
- SUPP-03 4 → 5 pages, SUPP-06 9 → 8, P2-04 9 → 8, P5-09 / P5-15 / P7-08 3 → 2: LLM / page-set variance; no rule change.

## `{STATE ABB}` placeholder (§3.2)

TRUE. Live `/our-team/` raw HTML: `<meta name="description" content="Meet our San Diego, {STATE ABB} mortgage team. …">`, the same text in `og:description` and `twitter:description`. It is in the head, not the body text, which is why the chat's body-text check missed it. No fix needed.

## Fallback (§3.8)

The run did not need the short crawler name or browser fallback (`coverage_extra` has no `shortName`).
