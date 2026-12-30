# B32 — Speed and reliability · HEAVY (SINGLE: Opus 5.5)

GO (Ken, 2026-12-30: "make the changes that you think best, and then do small test runs on your own"). WO-001…012 were built and tested by the chat; this batch has only the exit left (WO-B32-090).
Source: the chat's speed + reliability scan and the OpenAI Codex review of its prototype (Project docs `claude/seo-app-v2-speed-reliability-scan_2026-12-30_0435.md`, `claude/seo-app-v2-codex-review-verified_2026-12-30_1105.md`).
Inputs: this file, `fork/reports/B32.md`, `fork/adr/ADR-046-one-visit-and-coverage-gaps.md`, `fork/FORK.md`.

## Rules

- STATE protocol: never ask Ken; documented default + revert phrase in `fork/reports/B32.md` § Decisions.
- Contracts 1.15.0 with a K3 change: app and both sidecars are rebuilt together (`start-build.sh` does it).
- Unaffiliated sites: read only, normal pacing, no contact.
- Session checks: `pnpm types:check`, `lint`, `test`, `format:check`, sidecar tests, map suite vs `fork/BASELINE.md`.

## Work orders

| WO  | What                                                                                                                                       | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| 001 | Sites over 50 pages: media weight, page lists and "not followed" counted once per site, not once per batch                                 | built  |
| 002 | One browser visit per page: axe inside the render, JS-off view only where a check quotes it, first-screen picture before the scroll        | built  |
| 003 | Speed test: performance category only, no full-page picture; 45 s wait kept                                                                | built  |
| 004 | An optional step that fails twice is skipped; a failed or late step never replaces good results; one page that cannot be saved fails alone | built  |
| 005 | Bot comparison: own unit, 4 at once, one per bot, judged in request order, 20-min limit                                                    | built  |
| 006 | Retries and time limits: saved data, AI calls, dropped pages, crashed Chromium, one 20-min budget per unit                                 | built  |
| 007 | Check page keeps asking for progress                                                                                                       | built  |
| 008 | Saved pages read 4 at a time before the AI step; outside links beside own links; newest good render batch only                             | built  |
| 009 | `HANDBOOK_SIDECAR_MAX_RENDERS` reaches the container                                                                                       | built  |
| 010 | `Coverage.gaps`: the report names what it could not check                                                                                  | built  |
| 011 | Resource cap note no longer lost on the way to the run page (B31 WO-012)                                                                   | built  |
| 012 | P7-08 / P7-09: a speed test without a reading never counts as good                                                                         | built  |

### WO-B32-090 — exit (PC)

- Session checks against `fork/BASELINE.md`; BadGEO 0 / 0 and GoodGEO 0 with sidecar 4778.
- In-app Whole site reruns: antiquecandleco.com and wellnessforzebras.com. Compare with the last stored run of each: findings per rule and URLs. Expected changes only: P2-05 "heavier than 5 MB" and doubled pages (WO-001), P7-08 / P7-09 BLOCKED where no reading, new gap notes. Any other lost finding = investigate, fix, rerun.
- Stage times before / after in the report.
- Then one run of wellnessforzebras.com with `HANDBOOK_SIDECAR_MAX_RENDERS=5`: same findings and faster → keep 5, else back to 3.
- Tag `handbook-v3.20.0`; report completed; copy to `seo-app-exchange/from-code/`.

## Not in this batch (held list in the Project)

- Borderline speed readings measured three times, reuse of the browser's file answers, 8 AI calls at once, run cap by site size, resuming an interrupted run, AI step in batches of 20.
- WO-HELD-W1…W8, held list §8 and §9.
- M1 upstream sync (was due 2026-12-26): after this batch, never mixed in.
