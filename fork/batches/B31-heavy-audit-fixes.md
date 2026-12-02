# B31 — Audit fixes (2026-12-02) + open rows after B30 · HEAVY (SINGLE: Opus 5.5)

HOLD. Runs only after Ken says "run the list"; the chat then sets STATE (`current_batch: B31`, `status: not-started`, B31 row `todo`). Until then STATE keeps `status: done` and the B31 row `hold`.
Source: Project chat audit 2026-12-02 (Project doc `claude/seo-app-v2-audit_2026-12-02_0230.md`). Repo state audited: `4c20ab11` (B30 done, tag `handbook-v3.18.0`).
Inputs: this file, `fork/reports/B30.md`, `fork/reports/field-round-b30-2026-12-01.md`, `fork/reports/field-apexhm.com-2026-12-01.md`, `fork/FORK.md`, `fork/MAINTENANCE.md`.

## Rules

- HEAVY because of WO-012 (contract field). Every other WO stays deterministic and contract-free.
- STATE protocol: never ask Ken; documented default + revert phrase in `fork/reports/B31.md` § Decisions.
- B20 prevention: red test at the public entry point first (`fork/runs/b31/wo<NNN>-red.txt`) → class fix at one derivation point → guard. Each fix keeps its true case open.
- Unaffiliated sites: read only, normal pacing, no contact.
- Ken's scope rules decide every borderline call: only checks that affect Google rankings, SEO or GEO (2026-11-18); nothing up to interpretation, black or white (2026-11-26); a site check is plug and play, and a failure is found and fixed, not reported (2026-11-28).
- Session checks: `pnpm types:check`, `lint`, `test`, `format:check`, map suite (`pnpm exec vitest run --root fork/scripts lib/`) vs `fork/BASELINE.md`.
- Red logs: no home path in committed files (`sed -i "s#$HOME#~#g" fork/runs/b31/*.txt` before commit).
- Queue rows: the first run adds one `fork/queue.md` row per WO (single-space cells, inside the prettier-ignore block).

## Work orders (in this order)

### WO-B31-001 — a site under the page limit is read in full, every run

- Evidence: apexhm.com run `hb-ea597016` (B30 exit, Quick 50, site 38–39 pages) did not read `/funnels/jlodge-purchase-…` or `/funnels/jlodge-refinance-…` (both linked from the home page) and read `/funnels/jlodge-arm-…` instead. The B30 report names "crawl order variance in the upstream crawler" without a cause. SUPP-03, SUPP-06, P2-04, P5-09, P5-15 and P7-08 counts moved with the page set.
- Done when: cause named from the two stored runs (page lists, home raw HTML links, crawl stage rows); class fix at one point; guard = BadGEO seed (home links ≥ 3 `noindex, nofollow` pages absent from the sitemap) read in full on two reruns; an under-limit run that leaves a discovered same-host HTML URL unread names it on the run page.
- Revert phrase: none (defect).

### WO-B31-002 — hygiene findings never in Must / Should

- Evidence: `registry-effect.json` gives P8-02 (colour contrast) `hygiene` ("no search or AI effect"); `checks/axe-rules.ts` opens it S2, so it shows under Should fix and in the dashboard top fixes. `fixList.ts` folds hygiene only for S3 / S4 (WO-B22-001).
- Done when: every finding whose effect is `hygiene` sits in its group's Housekeeping fold; top fixes skip hygiene; grade and CSV unchanged; `fixList` test with an S2 hygiene finding.
- Revert phrase: "hygiene can be Should".

### WO-B31-003 — AI-judged findings in their own section

- Evidence: LLM findings sit in Must / Should / Nice beside black-and-white ones (sorted after them). apexhm P5-04 moved 4 → 6 pages between reruns with no rule change (B30 exit). Runs carry "llm unsure … unstable" and "output failed schema validation twice" BLOCKED items (antiquecandleco.com 2026-11-28, wellnessforzebras.com 2026-11-27). Held list 4.4 (offered 2026-11-26).
- Done when: Must / Should / Nice hold deterministic findings only; AI-judged findings sit in one collapsed "AI review (judgment, not pass / fail)" section after Nice, with the same done state; dashboard top fixes deterministic only; client report and CSV show the source; grade unchanged (LLM findings never cap, ADR-019).
- Revert phrase: "AI findings back in the fix list".

### WO-B31-004 — AI verdicts repeat on an unchanged site (was WO-B17-012, deferred run 85)

- Evidence: temperature 0 never verified on Sonnet 5.5; the verdict cache keys on model + prompt sha256, so a changed page set gives fresh verdicts.
- Done when: flip count on one stored site, two judge passes over the same stored evidence (≤ $0.50); one probe call with temperature 0 on `claude-sonnet-5-5` through the Anthropic base URL: accepted → judge and map use it; refused → default kept, reason recorded; schema-validation failures counted per item and the request schema fixed where the cause is ours. Target ≤ 1 flip per 10 items.
- Revert phrase: "default temperature".

### WO-B31-005 — judge model id follows the API base URL

- Evidence: `llm/model.ts` `DEFAULT_MODEL = "anthropic/claude-sonnet-5.5"` (an OpenRouter id). This install calls `api.anthropic.com` (RUNBOOK § LLM checks), so a lost `HANDBOOK_LLM_MODEL` line in `.env.local` leaves every AI item BLOCKED with no named cause.
- Done when: with the Anthropic base URL, OpenRouter ids map to Anthropic ids, or the start check names the mismatch; preflight prints the model in use; guard test.
- Revert phrase: none.

### WO-B31-006 — ops gaps

- (a) MAINTENANCE M5 step 5, open since B13: `start-build.sh` does not use `fork/scripts/ops/sidecar-up.sh` (two start paths). Done: `start-build.sh` calls it; M5 step 5 removed.
- (b) RUNBOOK restore drill never recorded. Done: drill run once (scratch database; row counts of `handbook_run` and `projects`); result line in RUNBOOK.
- (c) No database-size watch (the watchdog checks disk, backups and the 1 GB storage bucket, not the Supabase database). Done: `ops status` prints `db_size_mb`; the watchdog warns at ≥ 80 % of `HANDBOOK_DB_LIMIT_MB` (default 500).
- (d) WO-B13-F01: `Promise.all` over one `db` client timed out at 5 s on 6 / 7 requests (sequential 0.7 s), never followed up. Done: hot-path `Promise.all` over `db` listed; each made sequential or pool-safe; guard. Close WO-B13-F01.
- Revert phrases: none.

### WO-B31-007 — weekly ops summary without a session

- Evidence: the MAINTENANCE loop log has no M5 row since B13 (2026-11-20); nothing starts M5. A red watchdog is a Windows toast only until `RESEND_API_KEY` + `HEALTH_ALERT_EMAIL` are set (Ken item).
- Done when: `openseo-weekly.timer` (Sunday, after the self-test) runs a script (no LLM) that writes `ops status`, 7-day watchdog level changes and restart counts, self-test, backup age, disk and database size to `$OPS_EXCHANGE_DIR/ops-weekly-<date>.md` (default `seo-app-exchange/from-code/`) and one M5 row in the loop log. Plus `ops notify-test`: one test toast + email through the W8 path, printing only the HTTP status (lets Ken confirm the alert email after adding the `.env.local` lines).
- Revert phrase: "no weekly summary".

### WO-B31-008 — field-test ledger and convergence current

- Evidence: `fork/FIELD-TESTS.md` ledger and Rounds stop at 2026-11-24; `fork/reports/convergence.md` says "Done: no · 0 of 2". Outside the ledger since: wellnessforzebras.com (Semrush), evolvedmechanical.com + antiquecandleco.com (round 3, Semrush), apexhm.com (Screaming Frog).
- Done when: `field-test.ts --tool "Screaming Frog"` reads Frog exports (`FROG_MAP`); the 4 comparisons are in the ledger with verdicts; M6 convergence wording is tool-agnostic ("tool-only row"); `convergence.md` regenerated; the report names what is left to "done".
- Revert phrase: none.

### WO-B31-009 — live pass of round-3 app-only findings (held 6.1)

- Evidence: evolvedmechanical.com 60 (`hb-34633162`) and antiquecandleco.com 93 (`hb-da7825ff`) never checked live (B30 field round 3.4: budget).
- Done when: every S1 / S2 finding + 10 sampled S3 / S4 per site checked live, verdict per row; a false reading that is deterministic and small is fixed here (red test first), any other is queued with its case.

### WO-B31-010 — own images on unrendered pages are size-checked (held 6.2)

- Evidence: apexhm `Untitled-2.jpg` (182 KB, one team-member page) not measured; P2-05 reads rendered pages only.
- Done when: fetch-time size probe (HEAD, then a ranged GET when no length) for the site's own `<img>` on unrendered pages, capped and deduplicated; P2-05 names it; the apexhm Frog import misses 0.
- Revert phrase: "rendered pages only".

### WO-B31-011 — antiquecandleco.com readings not yet attributed (held 6.3, 6.4)

- Evidence: SUPP-17 page sets (10; 57 product pages ≈ 0 own words); P3-20 S2 (3 pages, `/checkouts/` XHR disallowed); P2-05 88 → 464 pages after the 100 KB line.
- Done when: each checked live; false → fix or queue; true → noted in the field report.

### WO-B31-012 — SUPP-20 resource cap note stored (held 6.5)

- Evidence: SUPP rules get no item-status row (ADR-020), so "N resource URLs checked (cap 300)" is never stored (nwpersonaltraining.com).
- Done when: additive coverage field (contract minor bump + ADR); the run page shows the cap note when the cap was hit.

### WO-B31-090 — exit

- Session checks; BadGEO 0 / 0, GoodGEO 0; goldens Δ listed; in-app apexhm.com rerun reads every page; `fork/reports/B31.md` with Decisions (revert phrases); tag `handbook-v3.19.0`; copies to `seo-app-exchange/from-code/`.

## Not in this batch

- Dependency advisories (`pnpm audit --prod` 2026-12-02: 4 critical, 15 high, all in upstream's tree; upstream `main` not fixed; app bound to 127.0.0.1): checked at M1 (MAINTENANCE M1 step 6). An override in `pnpm-workspace.yaml` is an upstream-file edit → ask Ken first.
- Next field round after B31: 3 matched sites on `handbook-v3.19.0`, one with ≥ 100 sitemap URLs, Screaming Frog as the second opinion (M6).
- Held list §4 items (phrases only): "store the shown scope count", "add click depth", "add the Semrush length checks".

## Residual weaknesses

- SUPPORTED: WO-001's cause is unknown until the stored runs are compared; it may sit in upstream crawler code (then a hook-sized fix or ESCALATE).
- SPECULATIVE: the Anthropic endpoint may refuse temperature 0 for Sonnet 5.5 (WO-004 records it).
- SPECULATIVE: separating AI findings (WO-003) may make Ken read them less; they stay one click away.
