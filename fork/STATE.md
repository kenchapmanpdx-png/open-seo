# STATE (read first, every run)

autonomy: AUTOPILOT (AUTOPILOT = unattended, BLUEPRINT §1.7; INTERACTIVE = Ken typed the command in a live session)
mode: SINGLE (SINGLE = Opus 5.6 for every batch; SPLIT = fallback, BLUEPRINT §1.0)
status: done (not-started | in-progress | needs-ken | done)
needs_ken: (none blocking; B33 done run 126). Top up DataForSEO (HTTP 402 on site-audit Lighthouse); WO-B31-008 BLOCKED-KEN; see § needs_ken detail.
current_batch: B33
batch_file: fork/batches/B33-light-fixes-from-first-live-runs.md
required_model: Opus 5.6 (SINGLE)
current_run: 126
next_action: ALL BATCHES DONE (B33 exit run 126, tag handbook-v3.20.0). Next: M1 upstream sync (was due 2026-12-26; LIGHT loop, `fork/MAINTENANCE.md` M1), then the next field round (3 matched sites, Screaming Frog as second opinion, M6).
contracts_version: 1.15.0 (B32: ADR-046 K3 `axe` on /render, `Coverage.gaps`, `missed` / `unchecked` / `timeLimit`; sidecars need a rebuild; 1.14.0 B31 run 125: ADR-045 Coverage.resourcesCap (SUPP-20 cap note), sidecars need rebuild; 1.13.0 B30 run 120: ADR-044 ProbeFailure + OutboundData.links[].failure, LinkProbe split to contracts/link-probe.ts; sidecars need rebuild; 1.12.0 B28 run 114: ADR-042 K3 POST /tls request / response, collector `certificate` (SUPP-28, wiring run 115); sidecar 1.4.0; B19 run 89: ADR-033 K3 abortUrls / mainWords / aborted robots, RenderData js.mainWords + js.robotsBlocked; 1.10.0 B17 run 84: ADR-032 PageSnapshot `redirectChain` + `doctype`, SUPP-21…26; 1.9.0 B15 run 82: ADR-031 collectors `linkTargets` + `resources`, `LinkProbe`, SUPP-20; 1.8.0 B14 run 76: ADR-029 report categoryScores + finding categories; 1.7.0 B11 run 55: scaled content + copy quality additions, ADR-022…024; 1.6.0 B10 run 53: closed B9 escalations — SafeFetch ttfbMs + request headers, bot-fetch excerpt, noJs opacity count, PageMarkup.firstAnswerNosnippet, EVIDENCE_RETAIN_RUNS 2; no K3 change; 1.5.1 B8 R2 follow-up: additive B9 inputs, render-data split, no K3 change; 1.5.0 B8 R2: K2/K3 full-read additions, K14 PageProfile, K15 SiteFactMap, SUPP registry, report depth/coverage/escalations; 1.4.0 B5 R3: integration contracts K9–K13, ADR-013…017; B5 R3: integration contracts K9–K13, ADR-013…017; 1.3.0 B5 R1: loose K8 MCP outputs, `CheckContext.fetchOffsite`, render forms, axe sampleTexts, Lighthouse renderBlocking; 1.2.0 B3 R2; 1.1.0 B3 R1; 1.0.0 frozen at end of B1)
extra_site: https://bluetreefunding.com (third golden from B8 R3)
levers: L1=off L2=off (B1 R5 probe decides; SPLIT only)
look_choice: C (Ken, 2026-11-21 00:43, picked from chat mock-ups; A | B | C | upstream; B16, `fork/NOVICE-CLEANUP.md` §4)

## needs_ken detail

Moved verbatim from the `needs_ken:` line on 2026-12-02 (the line passed 2 000 characters, where file readers cut lines). The `needs_ken:` line above stays the one `start-build.sh` reads.

- DataForSEO HTTP 402 (payment required) on every upstream Site Audit Lighthouse call, 2026-12-31 run 126: top up the DataForSEO balance (Handbook speed test uses the sidecar, unaffected).
- B33 exit run 126: 5 renders kept (`HANDBOOK_SIDECAR_MAX_RENDERS=5`, `HANDBOOK_RENDER_CONCURRENCY=5` appended to `.env.local`); revert phrase "stay at 3". Audit `832892b5` (wellnessforzebras.com) stays `running` in the database: lost when a second autopilot session stopped the app mid-finalize; harmless, delete if it shows in the list.
- ALL BATCHES DONE (B33 last, run 126, tag handbook-v3.20.0; earlier: B30 last; run 122 closed WO-B30-007 SUPP-27 canonical-variant false reading). B30 exit done run 121 (tag handbook-v3.18.0; field round open rows §3.4 round-3 live pass, §3.7 SUPP-20 cap note needs a contract field: fork/reports/field-round-b30-2026-12-01.md); earlier batches done (B29 run 119 tag handbook-v3.17.1; B28 run 118 tag handbook-v3.17.0; B27 run 113 tag handbook-v3.16.0; B26 run 108 tag handbook-v3.15.0; B25 run 106 tag handbook-v3.14.0; B22 run 103 tag handbook-v3.11.0; B23 run 103 tag handbook-v3.12.0; B24 run 104 tag handbook-v3.13.0).
- BLOCKED-KEN left in fork/queue.md: WO-B22-006 fix-list ordering (needs your Google sign-in); WO-B6-012 AI traffic receiver + billable Vercel drain (add an ai_traffic_site row, run `fork/scripts/deploy-receiver.ts`); WO-B9-026 in-app perf half.
- Optional: K4 alert email (`RESEND_API_KEY` + `HEALTH_ALERT_EMAIL`); BING_WEBMASTER_API_KEY; BYOK OpenAI / Gemini / Perplexity keys; CRUX_API_KEY (P7-10); live MCP run with an OAuth client; salonvata Semrush pages XLSX (#9, S13).
- Decisions for you:
  - B29 revert phrases (fork/reports/B29.md § Decisions, incl. "identity pages on top of the limit", "samples on top of the limit", "store the shown scope count" — the "sitemap changed 477 → 476" line needs a contract field, not built)
  - B28 revert phrases (fork/reports/B28.md § Decisions, incl. "skip internal nofollow", "probe loops count", "one Lighthouse run is enough", "HTTPS fixtures", "add click depth")
  - B28 in-app antiquecandleco.com corrected readings (P3-08 / SUPP-30 / P2-12) to confirm at the next field round
  - B27 revert phrases (fork/reports/B27.md § Decisions, incl. "wait for every request size", "one render step", "stop at the archives")
  - B26 revert phrases (fork/reports/B26.md § Decisions, incl. "no answer is dead", "dotless host not dead")
  - B26 whyracingevents.com golden F07 / F18 need a new verdict (WO-002 removed false readings)
  - round 3: evolvedmechanical.com refuses the app user-agent (fork/reports/field-evolvedmechanical.com-2026-11-28.md), drop or replace
  - B25 revert phrases (fork/reports/B25.md § Decisions, incl. "any full page means not tested")
  - B24 "site refusal stays provisional" / "429 counts as a site refusal" (fork/reports/B24.md)
  - B23 revert phrases (fork/reports/B23.md § Exit: "missing canonical stays S1", "named-group gap stays S1", "x-default required", "any year in headings", "429 counts as a block")
  - B22 "429 is not a sitemap error" (P3-12)
  - B22 grade-spread / effect-map phrases (fork/reports/B22.md)
  - B20 handbook wording (fork/reports/B20.md § Exit).
- Look C is live.
- Closed 2026-11-25: K1 Windows autostart installed (`install-autostart.ps1` printed `unchanged`; reboot test passed 2026-11-25); `wip/b16-run81`, `ken/rebase-v0.1.31`, `ken/rebase-v0.1.31-m1` deleted
- B33 revert phrases (`fork/reports/B33.md` § Decisions): "blocked is blocked", "unknown page type loses the page", "one speed part", "no sign-in check".
- B32 revert phrases (`fork/reports/B32.md` § Decisions): "three visits per page", "full Lighthouse", "fail the whole run", "no bot time limit", "stay at 3", "missing speed reading is a pass".
- B31 revert phrases (`fork/reports/B31.md` § Decisions): "hygiene can be Should", "AI findings back in the fix list", "default temperature" (temperature 0 refused by the API; default kept), "no weekly summary", "rendered pages only", "no device probe".
- B31 WO-008: Semrush exports for wellnessforzebras.com, evolvedmechanical.com, antiquecandleco.com were never saved to `fork/fixtures/external/`; save the 3 CSVs, then rerun `field-test.ts --convergence`.
- B30 revert phrases (`fork/reports/B30.md` § Decisions): "read the last robots tag", "999 is dead", "root probe only", "unreachable is not dead", "no image size check", "one line per page", "judge variants as their canonical".

Optional BLOCKED-KEN items (do not block B8–B11):

- WO-B6-012: add an ai_traffic_site row, run `fork/scripts/deploy-receiver.ts` (alters traffic_ingest role, creates a billable Vercel drain)
- BING_WEBMASTER_API_KEY: live Bing sync + a real AI Performance CSV import (WO-B6-021/022)
- BYOK provider keys (OpenAI/Gemini/Perplexity): live smoke (WO-B6-031; Anthropic passed run 25)
- Live MCP run with an OAuth client
- CRUX_API_KEY (free Google Cloud key, CrUX API enabled): live CrUX field data for P7-10 (WO-B9-029; code done, P7-10 BLOCKED without it)

## Protocol (every run)

1. Never ask Ken a question and never wait for input. Unclear → choose the documented default (BLUEPRINT, ADRs, build-plan) or the most conservative reversible option; record the choice in the batch report.
2. Model guard: SINGLE → must be Opus 5.6 (Fable 5.2 accepted; a build already started on Opus 5.5 may finish). SPLIT → own model vs batch's Model column. Mismatch → set `status: needs-ken`, `needs_ken: switch model to …`, commit, exit.
3. Set `status: in-progress`. Open `batch_file`; resume at `next_action`.
4. Missing credential or access (run `bash fork/scripts/preflight.sh`; never read `.env*`) → mark only the dependent WOs/steps `BLOCKED-KEN` and continue everything else.
5. End of run scope or ~70% context: commit (every run must produce ≥1 commit; it is the autopilot progress signal), update this file (run log, next_action; table rows with single-space cells — the Run log and `fork/queue.md` sit inside prettier-ignore blocks, so prettier does not pad them). AUTOPILOT → exit. INTERACTIVE → keep going (auto-compact handles context).
6. Batch exit gate met → write `fork/reports/{batch}.md`, set next batch below, commit + push. SINGLE → continue into the next batch in table order (B15 → B17 → B16 → B18 → B19 → B20 → B21 → B22 → B23 → B24 → B25 → B26 → B27 → B28 → B29 → B30 → B31 → B32 → B33), skipping any batch with status `hold`; none left → `status: done`, exit. SPLIT → `status: needs-ken`, `needs_ken: switch model to …`, exit.
7. Last batch in the sequence with a batch file and not on `hold` (B33) complete → `status: done`; `needs_ken:` stays one short line (under 300 characters; `start-build.sh` reads it); § needs_ken detail lists every `BLOCKED-KEN` item left in `fork/queue.md`, optional keys and decisions, one bullet each; commit + push.
8. `status: needs-ken` only when no remaining work in the current or any later batch can proceed without Ken.
9. Ken switches to SPLIT (weekly usage low) → follow SPLIT rules from the next run. Weekly limit fully reached → autopilot stops; resume later with the same command.

## Batch sequence

| Batch | File                                                 | Model (SPLIT) | Status             |
| ----- | ---------------------------------------------------- | ------------- | ------------------ |
| B1    | fork/batches/B1-heavy-foundation.md                  | HEAVY         | done               |
| B2    | fork/batches/B2-light-deterministic.md               | LIGHT         | done               |
| B3    | fork/batches/B3-heavy-judgment.md                    | HEAVY         | done               |
| B4    | fork/batches/B4-light-product-deploy.md              | LIGHT         | done               |
| B5    | fork/batches/B5-heavy-v1-signoff.md                  | HEAVY (Opus)  | done               |
| B6    | fork/batches/B6-light-integrations.md                | LIGHT         | done               |
| B7    | fork/batches/B7-heavy-v2.md                          | HEAVY         | done               |
| B8    | fork/batches/B8-heavy-full-read-design.md            | HEAVY         | done               |
| B9    | fork/batches/B9-light-full-read-build.md             | LIGHT         | done               |
| B10   | fork/batches/B10-heavy-full-read-signoff.md          | HEAVY         | done               |
| B11   | fork/batches/B11-heavy-scaled-content-copy.md        | HEAVY         | done               |
| B12   | fork/batches/B12-light-rebase-reliability.md         | LIGHT         | done               |
| B13   | fork/batches/B13-heavy-dependability.md              | HEAVY         | done               |
| B14   | fork/batches/B14-heavy-novice-ui.md                  | HEAVY         | done               |
| B15   | fork/batches/B15-heavy-accuracy.md                   | HEAVY         | done               |
| B17   | fork/batches/B17-heavy-accuracy-2.md                 | HEAVY         | done               |
| B16   | fork/batches/B16-heavy-novice-cleanup-restyle.md     | HEAVY         | done               |
| B18   | fork/batches/B18-heavy-field-test-1.md               | HEAVY         | done               |
| B19   | fork/batches/B19-heavy-field-tests-3-5.md            | HEAVY         | done               |
| B20   | fork/batches/B20-heavy-cap-scope-speed.md            | HEAVY         | done               |
| B21   | fork/batches/B21-heavy-round2-class-fixes.md         | HEAVY         | done               |
| B22   | fork/batches/B22-heavy-relevance-convergence.md      | HEAVY         | done               |
| B23   | fork/batches/B23-heavy-external-review-fixes.md      | HEAVY         | done               |
| B24   | fork/batches/B24-heavy-site-refuses-helper.md        | HEAVY         | done               |
| B25   | fork/batches/B25-heavy-precision-fixes.md            | HEAVY         | done               |
| B26   | fork/batches/B26-heavy-precision-fixes-2.md          | HEAVY         | done               |
| B27   | fork/batches/B27-heavy-run-reliability.md            | HEAVY         | done               |
| B28   | fork/batches/B28-heavy-coverage-scope.md             | HEAVY         | done               |
| B29   | fork/batches/B29-light-limit-cleanup.md              | LIGHT         | done               |
| B30   | fork/batches/B30-light-field-test-4.md               | HEAVY         | done               |
| B31   | fork/batches/B31-heavy-audit-fixes.md                | HEAVY         | done               |
| B32   | fork/batches/B32-heavy-speed-reliability.md          | HEAVY         | done (exit in B33) |
| B33   | fork/batches/B33-light-fixes-from-first-live-runs.md | LIGHT         | done               |

## Run log

Runs 1–112: `fork/reports/run-log-r001-r112.md`. Keep about the 10 newest runs here; at a batch exit move older rows there (verbatim, compact cells).

<!-- prettier-ignore-start -->
| Run | Date | Model | Done | Next |
| --- | --- | --- | --- | --- |
| 114 | 2026-11-28 | Opus 5.5 (autopilot) | B28 run 114. WO-005 done: decideScope target = limit (was 90 %), archives largest first, then the smallest section that fits (else largest, repeat), About/Contact section last (census `identitySections`); `coverage.scope.subdomainsNotRead` + scope line "x not read: main host only" (ADR-040 addendum); red fork/runs/b28/wo005-red.txt → green; acc case now leaves out only /blogs/ (478 of 609). WO-001 done: Semrush catalog 97 (tsv) all mapped; AHREFS_MAP 63; map tests (titles complete, every sa() code real: red on head-tags (charset) → row 115 explicit GAP); 44 proving tests (checks/b28-proof-a/b/c); fork/reports/coverage-semrush-ahrefs-2026-11-28.md: 22 GAPs, sa() rows never reach the novice fix list. WO-004 part 1: start check names expired / wrong-name certificate; sidecar 1.4.0 POST /tls (live smoke: example.com, expired / wrong-host badssl read), contracts 1.12.0, ADR-042; Dockerfile copies tls.ts; both sidecars rebuilt, /health 1.4.0 / 1.12.0. types 0 · lint 0 · tests 455/2990 · sidecar 14/14 · tracked format clean | WO-004 part 2 (SUPP-28 collector + check), WO-002, WO-003, exit |
| 115 | 2026-11-28 | Opus 5.5 (autopilot) | B28 run 115. WO-004 done: collector `certificate` (sidecar `/tls`, one call per run on the axe unit, `readAt` stored so days left replay the same) + SUPP-28 `headers.certificate` (≤ 14 days S2, below TLS 1.2 S4, not read → N/A with reason); red fork/runs/b28/wo004-red.txt → green; Semrush 27/28 → SUPP-28, 29/42 skip reasons. WO-002 part 1: first items (S211 + 5 Ahrefs proof rows in proof-d, S104 → P4-01, skip reasons 10/135/218); GAP #1/#6 P3-08 failing targets + redirect loops (403/429 out), #3 SUPP-29 robots.txt unreadable lines, #4 unreadable child sitemaps (P3-12), #13 SUPP-30 text compression from the Lighthouse audit (additive `uncompressed`, ADR-043), #19 empty H1 (P4-01), #22 double slash (P2-12); one red file each. Replay r115 (WO-004 code): BadGEO 0/0 (blocked 5), GoodGEO 0, contract 0. SUPP-30 fired on every fixture page (fixture server never compressed: true reading) → badgeo-serve gzips HTML/CSS/JS when asked; r115c: BadGEO 0/0 (blocked 5, SUPP-29 seeded + fired), GoodGEO 0, contract 0. Live certificate smoke not run (sidecar token load denied in this session). types 0 · lint 0 · tests 458/3012 · tracked format clean | WO-002 rest, seeds, WO-003, exit |
| 116 | 2026-11-28 | Opus 5.5 (autopilot) | B28 run 116. BadGEO seeds for the run-115 rules (failing-links: loop + 500 → P3-08; sitemap-index → unreadable child → P3-12; empty H1 → P4-01; `/notes//double-slash.html` → P2-12). WO-B28-002 part 2 (ADR-043 addendum, additive head.tagCounts + sitemap source bytes / urlCount / truncated, 1.12.0 kept): #7 multiple title / description (P4-01 S3) and distinct canonicals (P3-04 S3); #8 sitemap 50 MB / 50,000 URLs (P3-12) + bug fix: a sitemap past the 2 MB fetch cap failed XML parsing, lost all its URLs and (since r115) read as unreadable → its `<loc>` values up to the cap are now read; #10 SUPP-31 `<html lang>`; #11 SUPP-32 charset (`<meta charset>` kept as head.meta.charset); #20 HTTPS→HTTP canonical (P3-04); #21 hreflang invalid code / one URL two languages / two URLs one language (P3-24). Skips with reason: #9 #12 #14 (WO defaults), #15 (needs fetches), #16 (no ranking effect), #18 (page age); #2 by design. #5 HTTP-only deferred (fixtures are HTTP). Red files fork/runs/b28/wo002-{07,08a,08b,10-11,20,21}-red.txt. Replay r116b/c: BadGEO 0/0 (blocked 21, no sidecar; hostile-links gains a true P3-24 once the gate opens), GoodGEO 0. types 0 · lint 0 · tests 459/3022 | #5, S212, WO-003, exit |
| 117 | 2026-11-28 | Opus 5.5 (autopilot) | B28 run 117. WO-B28-002 done: #5 HTTP-only site → P3-01 S1 "Site is served over plain HTTP, not HTTPS" when run origin and home canonical are both http: on a public host; loopback / private hosts exempt, also behind wildcard DNS (`127.0.0.1.nip.io` = the fixtures; conservative choice over HTTPS fixtures, ADR-043 addendum §6); S212 click depth → skip (handbook §0: heuristic, not enforcement-grade). WO-B28-003 done: SUPP-27 (`crawl.supp-nofollow` in supp-links.ts): S2 target reached only through nofollow internal links, S3 mixed, S3 indexable page with nofollow robots meta / X-Robots-Tag; noindex / Disallowed / account / cart / search exempt; findings list the linking pages (B20 convention); S123 → SUPP-27 (revert "skip internal nofollow"); registry-supp / tags / effect / index wired. Red files fork/runs/b28/wo002-05-red.txt, wo003-red.txt. BadGEO seed /nofollow-links.html; r117c BadGEO 0/0 (blocked 21, no sidecar), GoodGEO 0, contract 0. Precision gate stored part: rederive.ts on 21 stored runs → new rules flag 0 (only internal nofollow = Disallowed bot trap, verified live). types 0 · lint 0 · tests 459/3028 | WO-090 exit |
| 118 | 2026-11-29 | Opus 5.5 (autopilot) | B28 run 118 (exit). App rebuilt at HEAD; in-app antiquecandleco.com 520f3f66 PASS: scope "leave out /blogs/ (131), so 477 pages are in scope" (only /blogs/, as expected), 505 read of 541, capped, F 28.0 (two existing S1s open now that /pages/ is read, both true live), 82 findings. Precision gate live: P3-08 off-site 302 read as "redirect loop" (fix: loop only when hops followed), SUPP-30 one-run Lighthouse gaps on Shopify pixel files served gzip live (fix: own document or ≥ 2 runs), P2-12 %C2%AE read as uppercase (fix); goldens: K1 contract breaks — P4-01 S3 / SUPP-27 S2 / SUPP-28 S4 without severityReason, SUPP-27 PASS without evidence (dropped crawl.supp-nofollow on every run, crawl.head-tags on bluetree); all fixed, red files fork/runs/b28/wo090-\*-red.txt; contract-guard regex now matches parentheses. SUPP-27 re-derived on golden raw HTML: 0; P4-01 duplicate title on bluetree /pocket-nurse3/ true (pasted second document). Last 5 Ahrefs sa() rows remapped / skipped; fork/scripts map test rewritten (had failed since r117). Goldens b28r118: caught Δ 0 (bluetree 23 via b28r118b), letters Δ 0, fetches +0.08 %, time −0.34 % vs b27r113; certificates read live on all 8 (TLSv1.3). BadGEO 0/0 (blocked 5), GoodGEO 0, contract 0. grade-spread 2026-11-29-b28. types 0 · lint 0 · tests 459/3031 · sidecar 4/14 · fork/scripts 30 + node 41 | B28 done, tag handbook-v3.17.0; next: M1 2026-12-26 |
| 119 | 2026-11-29 | Opus 5.5 (autopilot) | B29 run 119 (whole batch). WO-002: 505 of 500 on hb-520f3f66 = 5 parameter-variant samples read uncounted (stored scope.variants.sampled 5); samples now count and only use the room home + pending in-scope sitemap leave, redirect target only within the limit, About / Contact right after home, render pass on the same budget; property test pages read ≤ limit; no golden capped → no replay. WO-003: 477 vs 476 = sitemap lists home, run read it as seed and dropped it from sitemapInScope; `sitemapPageUrls` shared by Check a site census and run counts; "sitemap changed" line ESCALATED (needs contract field). WO-001: list called capNotes without stored coverage (old "incomplete" + site-audit lines); list now parses coverage_extra; scopeLines = one builder, one line per case; proof on hb-520f3f66: "Page limit 500 reached after every in-scope page was read; 36 extra pages found through links were not followed." (list = run page). WO-004: fork/scripts lib suite in session checks, P5-13 DNS split still open (no field), fingerprint reason test exists. Red files fork/runs/b29/wo00{1,2,3}-red.txt. BadGEO r119 0/0 (blocked 21, no sidecar), GoodGEO 0, contract 0. types 0 · lint 0 · tests 461/3038 · fork/scripts lib 6/30 · sidecar 4/14 · tracked format clean | B29 done, tag handbook-v3.17.1; sequence end; next: M1 2026-12-26 |
| 120 | 2026-12-01 | Opus 5.5 (autopilot) | B30 run 120 (addendum, HEAVY): code WOs 001–006, red at the public entry point → class fix → guards each (red files fork/runs/b30/wo00{1..6}-red.txt). WO-001: stash "B30 run 120 partial" applied after its red test (3 red → green); robots metas merged at `readMeta` (one derivation point; bot metas merged per name; most restrictive max-image-preview wins); sweep: every robots reader tests the merged string. WO-002: `serverError` was ≥ 500 → 999 counted dead; now 500–599 only, 999 / > 599 info. WO-005: `ProbeFailure` (nxdomain / timeout / refused / tls / other) at probe.ts; outbound probes ask DoH once per probe for `other`, NXDOMAIN (Status 3) on first + late re-probe = dead; ADR-044, contracts 1.13.0 (no migration: collected JSON). WO-003: section soft-404 probes (≥ 2 pages, ≤ 10, largest first; S3 when the section is all noindex; P3-11 root only), no contract change. WO-004: FROG_MAP 33 names (decisions: Low Content / URL Parameters / H2 Multiple / Duplicate / Missing / duplicate share text = skip with reason; ids checked against the checks), Frog `URLs` column = count, sample fixture; importer run on the real export in place. WO-006: rule existed (P2-05 > 500 KB or 2× budget); now own images (host, subdomains, platform upload CDN) > 100 KB, third-party not judged; FROG_MAP → P2-05. types 0 · lint 0 · tests 461/3057 · fork/scripts lib 32 · tracked format clean | B30 exit: sidecars + app rebuild, replay, apexhm rerun, field round, tag v3.18.0 |
| 121 | 2026-12-01 | Opus 5.5 | B30 exit: sidecars rebuilt (contracts 1.13.0); BadGEO 116 / 0 / 0 with new seeds (/robots-two-tags.html, /funnels/ section soft 404), GoodGEO 0; goldens robots re-derive Δ 0; apexhm.com rerun hb-ea597016 PASS (P4-11 12→0, dead links gone, P3-10 /funnels/ S3, Frog missed 0); P2-05 one line per image (red + fix); antiquecandleco.com Whole-site rerun hb-da7825ff PASS (493 ≤ 500, 3 B28 false readings gone); field round §3.1–3.8 (3.4 / 3.7 open; SUPP-27 variant false reading → WO-B30-007); harness --size whole; whyracingevents F07 / F18 site-changed; checks types 0 · lint 0 · tests 461 / 3058 · map 6 / 32; tag handbook-v3.18.0 | WO-B30-007 |
| 122 | 2026-12-01 | Opus 5.5 | B30 follow-up WO-B30-007: SUPP-27 `crawl.supp-nofollow` skips a target whose canonical is another URL (antiquecandleco.com `?_pos=` variant false S2); red test first (`fork/runs/b30/wo007-supp27-red.txt`), BadGEO true case kept (self-canonical `/about/`); session checks green (types, lint, 3059 tests, map suite 32); status done |
| 123 | 2026-12-02 | Opus 5.5 (interactive) | Field round 3 live check (B30 field round §3.4): all 153 findings of hb-da7825ff (antiquecandleco.com) and hb-34633162 (evolvedmechanical.com, kept: short-name fallback works) checked live: 105 TRUE · 17 FALSE · 15 PARTIAL · 16 PLAUSIBLE. 17 class fixes, red first (fork/runs/r3live/): P6-04 WebPage chain, P6-14 visible player, SUPP-16 whitespace + collapsed text cap + question match, SUPP-12 network failure = not confirmed, P5-08 odd-format page, P5-02 title, P3-20 origin+path, P6-15 real time on example date, SUPP-17 median ≥ 50 %, normalizeUrl escape case, P3-12 non-HTML loc / old / cart route, P6-13 duplicate Product node, P7-02 hero choice, SUPP-03 letter words, SUPP-05 -N beside original + testing. 10 open rows (contract / sidecar / rule decisions). antiquecandleco.com now Cloudflare-challenges the full UA. Checks: types 0, lint 0, tests 3,074, map 32, BadGEO 0/0, GoodGEO 0 | report fork/reports/field-round3-live-2026-12-02.md; open rows for the next batch |
| 124 | 2026-12-03 | Opus 5.5 (interactive) | Field round 3 verify: app rebuilt on 55c65752 (build feca4e9d); in-app reruns PASS: antiquecandleco.com hb-e173c0d5 (494 pages, 93 → 83 findings, no fallback needed) and evolvedmechanical.com hb-6151962e (106 pages, 60, short-name fallback). The fixed false readings are gone; the 57-page SUPP-17 set is now inside the P3-12 cluster (same on pre-fix code, re-derived from stored HTML); P7-02 hero still picks a menu-drawer banner on /pages/* (open R3V-01, contract); SUPP-02 review redirector (open R3V-02). Report fork/reports/field-round3-verify-2026-12-03.md; tool fork/scripts/raw-dl.mts |
| 125 | 2026-12-08 | Opus 5.5 (interactive) | B31 run 125: WO-001 leftovers (BadGEO seed /lightbox-only/ read on 2 reruns, identical page sets, 0/0; apexhm in-app ×2 hb-233e0f23 / hb-0476cea8 read 82 each, every live sitemap URL, no "No XML sitemap", P3-19 fix names /sitemap_index.xml; SUPP-02 run difference = site serves device copies through one cache); WO-002/003 fix-list hygiene + AI section; WO-004 flips 1/11, temperature 0 refused; WO-005 model id per base URL; WO-006 ops gaps (closes WO-B13-F01); WO-007 weekly summary; WO-008 partial (Semrush exports BLOCKED-KEN); WO-010 own images on unrendered pages (Untitled-2.jpg named); WO-012 SUPP-20 cap note (contracts 1.14.0, ADR-045); WO-013 SUPP-33 device probe (apexhm / and /buy/). Sidecars + app rebuilt at HEAD. BadGEO 117 0/0 (blocked 5), GoodGEO 0, contract 0, goldens Δ 0 by construction. types 0 · lint 0 · tests 466/3097 · sidecar 4/14 · ops 43 · map 6/32. fork/reports/B31.md | B31 done, tag handbook-v3.19.0; next: M1 2026-12-26 |
| 126 | 2026-12-31 | Opus 5.5 (autopilot) | B33 exit WO-090 (closes WO-B32-090): session checks = BASELINE (types 0 · lint 0 · tests 471/3140 · sidecar 5/17 · ops 46 + ops-test · map 6/32 · tracked format clean); BadGEO 4778 118 pages 0/0 (blocked 5), GoodGEO 0. In-app wellnessforzebras.com Whole hb-6ac80e87 PASS 23 findings, 18/23 rules = hb-12bb77d0, 5 add pages (formerly unread ingredient pages; P7-09 lab flips), AI did not read 12 → 0; map.unreadable 10× one cause (pageType outside list, attempt 1 only, retry read all) → no fix. antiquecandleco.com Quick − /blogs/ hb-72d4c5e6 PASS 63: no S1 robots / JS-content, S3 suggestions block on 16 product pages, no gaps. 5 renders hb-2b4304dc: 23/24 rules = (extra P5-05 LLM), 5 min 47 s vs 7 min 10 s → 5 kept (.env.local append). First wfz audit 832892b5 lost: app stopped by a parallel autopilot session. DataForSEO 402 on upstream Lighthouse (BLOCKED-KEN). Harness `--skip`, fork/scripts/run-compare.ts. Tag handbook-v3.20.0 | ALL DONE; next: M1 upstream sync, field round |
<!-- prettier-ignore-end -->

## Batch history

| Batch | Model    | Started    | Finished   | Report              |
| ----- | -------- | ---------- | ---------- | ------------------- |
| B1    | Opus 5.5 | 2026-11-14 | 2026-11-14 | fork/reports/B1.md  |
| B2    | Opus 5.5 | 2026-11-14 | 2026-11-14 | fork/reports/B2.md  |
| B3    | Opus 5.5 | 2026-11-14 | 2026-11-14 | fork/reports/B3.md  |
| B4    | Opus 5.5 | 2026-11-14 | 2026-11-14 | fork/reports/B4.md  |
| B5    | Opus 5.5 | 2026-11-14 | 2026-11-14 | fork/reports/B5.md  |
| B6    | Opus 5.5 | 2026-11-14 | 2026-11-14 | fork/reports/B6.md  |
| B7    | Opus 5.5 | 2026-11-14 | 2026-11-14 | fork/reports/B7.md  |
| B8    | Opus 5.5 | 2026-11-18 | 2026-11-18 | fork/reports/B8.md  |
| B9    | Opus 5.5 | 2026-11-19 | 2026-11-19 | fork/reports/B9.md  |
| B10   | Opus 5.5 | 2026-11-19 | 2026-11-19 | fork/reports/B10.md |
| B11   | Opus 5.5 | 2026-11-19 | 2026-11-19 | fork/reports/B11.md |
| B12   | Opus 5.5 | 2026-11-19 | 2026-11-19 | fork/reports/B12.md |
| B13   | Opus 5.5 | 2026-11-20 | 2026-11-20 | fork/reports/B13.md |
| B14   | Opus 5.5 | 2026-11-20 | 2026-11-21 | fork/reports/B14.md |
| B15   | Opus 5.5 | 2026-11-21 | 2026-11-21 | fork/reports/B15.md |
| B17   | Opus 5.5 | 2026-11-21 | 2026-11-21 | fork/reports/B17.md |
| B16   | Opus 5.5 | 2026-11-21 | 2026-11-21 | fork/reports/B16.md |
| B18   | Opus 5.5 | 2026-11-22 | 2026-11-23 | fork/reports/B18.md |
| B19   | Opus 5.5 | 2026-11-23 | 2026-11-24 | fork/reports/B19.md |
| B20   | Opus 5.5 | 2026-11-24 | 2026-11-24 | fork/reports/B20.md |
| B21   | Opus 5.5 | 2026-11-24 | 2026-11-25 | fork/reports/B21.md |
| B22   | Opus 5.5 | 2026-11-25 | 2026-11-25 | fork/reports/B22.md |
| B23   | Opus 5.5 | 2026-11-25 | 2026-11-25 | fork/reports/B23.md |
| B24   | Opus 5.5 | 2026-11-25 | 2026-11-25 | fork/reports/B24.md |
| B25   | Opus 5.5 | 2026-11-25 | 2026-11-26 | fork/reports/B25.md |
| B26   | Opus 5.5 | 2026-11-27 | 2026-11-28 | fork/reports/B26.md |
| B27   | Opus 5.5 | 2026-11-28 | 2026-11-28 | fork/reports/B27.md |
| B28   | Opus 5.5 | 2026-11-28 | 2026-11-29 | fork/reports/B28.md |
| B29   | Opus 5.5 | 2026-11-28 | 2026-11-28 | fork/reports/B29.md |
| B30   | Opus 5.5 | 2026-11-30 | 2026-12-01 | fork/reports/B30.md |
| B31   | Opus 5.5 | 2026-12-08 | 2026-12-08 | fork/reports/B31.md |
| B32   | Opus 5.5 | 2026-12-30 | 2026-12-31 | fork/reports/B32.md |
| B33   | Opus 5.5 | 2026-12-30 | 2026-12-31 | fork/reports/B33.md |
