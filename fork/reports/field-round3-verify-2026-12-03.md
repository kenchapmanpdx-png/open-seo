# Field round 3: in-app rerun after the class fixes (2026-12-03)

Follow-up to `field-round3-live-2026-12-02.md`. The app was rebuilt on `55c65752` (build `feca4e9d`), and both sites were checked again in the app the same way as before: Check a site → Whole site, scope shown first, harness `ops e2e … --via check-page --size whole`.

| Site                  | Old run       | New run       | Harness | Pages read                     | Findings | Fallback                                    | LLM   |
| --------------------- | ------------- | ------------- | ------- | ------------------------------ | -------- | ------------------------------------------- | ----- |
| antiquecandleco.com   | `hb-da7825ff` | `hb-e173c0d5` | PASS    | 494 (audit 500 / 500, 0 % 403) | 93 → 83  | none needed: the full UA was not challenged | $1.10 |
| evolvedmechanical.com | `hb-34633162` | `hb-6151962e` | PASS    | 106 (audit 109)                | 60 → 60  | short name (`shortName: true`)              | $0.46 |

Both runs: db / list / page counts agree, not provisional, problems 0. Yesterday's Cloudflare 403 on antiquecandleco.com for the full UA was not seen by the app's crawl today.

## Fixed false readings: gone in the app

| Round 3 row | Rule                          | Old run                                     | New run                                                                         |
| ----------- | ----------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| antique F03 | P3-20 S2                      | 3 pages "blocks resources needed to render" | gone; the S4 "content unchanged" finding covers 479 pages                       |
| antique F16 | P6-15 placeholder sentinel    | 3 URLs                                      | gone                                                                            |
| antique F26 | SUPP-17                       | 16-page set, median 33 %                    | gone                                                                            |
| antique F27 | SUPP-27 nofollow-only         | 5 URLs                                      | gone                                                                            |
| antique F38 | sitemap loc canonicalises     | 1 (`%C2%AE` vs `%c2%ae`)                    | gone                                                                            |
| antique F39 | sitemap orphans / unlisted    | `/agents.md`, `/cart` listed                | missing-from-sitemap 5 → 4 (the 4 Shopify policy pages; true)                   |
| antique F61 | SUPP-03 repeated block        | 207 pages                                   | 22 pages; rows read are real repeats (home carousel + grid, product name twice) |
| antique F62 | SUPP-05 test/dev/numbered     | 17                                          | 6, all TRUE (test-manychat, ingredients-test-1/2, copy-of-…, …-test, …-copy)    |
| antique F93 | SUPP-16 "not in raw HTML"     | 12 pages                                    | 7 pages, only "does not stand alone" / word-count rows; no "not in raw" row     |
| evolved F13 | P6-04 Article isPartOf        | 30 URLs                                     | gone                                                                            |
| evolved F16 | P6-14 VideoObject not visible | 5 URLs                                      | gone                                                                            |
| evolved F48 | SUPP-12 thumbnail HEAD failed | 6 URLs                                      | 1 (`/`: embed with no VideoObject; TRUE)                                        |
| evolved F60 | SUPP-16 "not in raw HTML"     | 2                                           | 1: `/about/faq/` heat-pump answer is 420 words (length rule, TRUE)              |
| both        | P5-02 title                   | "The same statistic has different values"   | "Statistics differ across the site or lack a source and date"                   |

## Checked further

- **SUPP-17: 57 product pages (100 % shared) no longer listed as a page set.** This is not caused by the fixes. Re-deriving from the stored HTML of both runs (`fork/scripts/raw-dl.mts`, then the set and cluster functions) gives the same result on the old engine files (`a7dd394a^`) and on HEAD. The SKU pages form sets of 19, 17 and 3, each inside the P3-12 near-duplicate cluster, so by design they are reported under "Near-duplicate pages" and not again as a page set. In the old in-app run, one non-SKU page chained into the set (57 = 56 SKU + 1), so it was not inside one cluster. The new run read 55 SKU pages, with 49 in the cluster. The fact is still reported: "Near-duplicate pages" lists 49 of them.
- **P7-02 hero: only half fixed.** The drawer thumbnails (90 px) are skipped now, and the finding fell from 478 to 374 pages. On `/pages/*` (171 pages), though, the check now picks a 1200×600 Black Friday banner with `loading="lazy"` inside the mobile menu drawer (`div.menu-drawer__bfcm-banner`), which is still not the page's hero. A correct pick needs "first image inside `<main>`", and the image facts carry no location. That is a contract field: open row R3V-01.
- **New on evolvedmechanical.com:**
  - **Soft 404 (1 → 11 URLs): TRUE.** One probe per section now, and live every unknown URL 301s to `/` (checked with the short UA).
  - **Oversized images (43): B30 rule WO-B30-006.** It is new to this site because the old run predates B30.
  - **Internal links open a new tab (1, `/reviewus/`): FALSE.** `/?lrr_go=1&platform=google…` is on the site's own host but 302s to `search.google.com/local/writereview`, so it is an outbound review link. Telling it apart needs the redirect target of an on-site link that the crawl did not follow. Open row R3V-02.
- **LLM-judged items moved, as expected between runs:** awards 1 → 2, offer titles 3 → 1, superlatives and same-statistic gone on antique, detail key-facts 2 → 3 on evolved. None of them blocks a release.
- **Site-side counts moved slightly:** pages heavier than 5 MB 241 → 257, oversized images 464 → 477, HTML over 500 KB 58 → 60.

## Open rows added

| Row    | Rule    | What                                                                                              | Why not fixed now                                                               |
| ------ | ------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| R3V-01 | P7-02   | Hero = first image inside `<main>` (skip header, menu-drawer and nav images)                      | needs an image location field in `PageSnapshot.images` (contract; HEAVY batch)  |
| R3V-02 | SUPP-02 | `target=_blank` on an on-site link that redirects off-site (review redirectors) reads as internal | needs the redirect target of an unfollowed on-site link; one page, low severity |

The 10 open rows of `field-round3-live-2026-12-02.md` stand. R3V-01 joins the contract-field rows (F50 canonical on the probe, F21 ariaHidden) for the next HEAVY batch.

## Tool added

`fork/scripts/raw-dl.mts <run-id> <out-dir> [url-like]` downloads a run's stored raw HTML into a `rederive.ts` input directory (`index.tsv`). It reads the storage and DB settings from `.env.local` and never prints them. Outputs: `fork/runs/r3live/raw-old`, `fork/runs/r3live/raw-new` (gitignored).
