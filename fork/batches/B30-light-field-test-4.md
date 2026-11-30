# B30 — Lessons from field test 4 (apexhm.com, app vs Screaming Frog) · LIGHT (SINGLE: Opus 5.5)

Runs after B29 (STATE order B29 → B30). Inputs: this file, `fork/work-orders/WO-B30-001.md` … `WO-B30-004.md`, `WO-B30-090.md`, `fork/reports/B29.md`, `fork/scripts/lib/external-audit.ts`, `fork/FORK.md`.
Source: Project chat 2026-11-29 23:58 PT (`seo-app-exchange/from-chat/2026-11-29-2358-b30-field-test-4-lessons.md`). Owner order 2026-11-29: "do whatever needs done so we can use that data to train our app … just get it done".

## Rules

- LIGHT batch: no contract, DB schema or migration change. Anything that needs one → ESCALATE into `fork/reports/B30.md`; do not build it.
- STATE protocol: never ask Ken; documented default + revert phrase in the report.
- B20 prevention: red test at the public entry point first (output in `fork/runs/b30/wo<NNN>-red.txt`) → class fix at one derivation point → guard. Deterministic only. Each fix keeps its true case open.
- apexhm.com is unaffiliated: read only, normal pacing, no contact. Do not copy the apexhm CSVs into the public repo.
- Session checks: `pnpm types:check`, `lint`, `test`, `format:check`, map suite (`pnpm exec vitest run --root fork/scripts lib/`) vs `fork/BASELINE.md`.

## Evidence

- Site: apexhm.com (WordPress, LeadPops template; unaffiliated: read only, normal pacing, no contact).
- App run `hb-6e24de68-08a7-478b-a350-ec67087eecad` (project `d47f9418-61d5-4ec6-9466-8f98e98321e9`), build `handbook-v3.17.1`: 38 pages, 59 findings, F 39, no sitemap, not capped.
- Screaming Frog 23.1 (free) export: Windows `seo-app-exchange/issues_reports/` (44 CSV; `issues_overview_report.csv` = the 33 issue types with counts).
- Live checks from the site's own origin, 2026-11-28 / 29. Result: 0 real misses by the app; 2 app false readings; 1 gap in both tools.
- Rules: B20 prevention (red test at the public entry point first, output in `fork/runs/b30/wo<NNN>-red.txt` → class fix at one derivation point → guard). Deterministic only. Each fix keeps its true case open.

## Work orders

| WO         | Item                                                                                             | Detail                           |
| ---------- | ------------------------------------------------------------------------------------------------ | -------------------------------- |
| WO-B30-001 | several robots meta tags are one directive set (false reading, P4-11)                            | `fork/work-orders/WO-B30-001.md` |
| WO-B30-002 | HTTP 999 and other non-standard statuses are a bot block, not a dead link (false reading, P5-13) | `fork/work-orders/WO-B30-002.md` |
| WO-B30-003 | soft-404 probe also tests each top-level section (gap in both tools, P3-10)                      | `fork/work-orders/WO-B30-003.md` |
| WO-B30-004 | Screaming Frog exports can be compared automatically                                             | `fork/work-orders/WO-B30-004.md` |
| WO-B30-090 | Exit                                                                                             | `fork/work-orders/WO-B30-090.md` |

Order: WO-001 → WO-002 → WO-003 → WO-004 → WO-090 (one in-app rerun of apexhm.com, field report, tag `handbook-v3.17.2`).

## Not in this batch (chat backlog)

(stay on the chat's backlog)

- Oversized-image threshold vs Frog's 100 kB (2 own images at 134 / 178 kB): no change.
- Full Screaming Frog issue catalogue (only the 33 seen are mapped).
- AI-judged placeholder `{STATE ABB}` on the team page: not found in `/our-team/` body text by the chat; unverified.

## Residual weaknesses (from the chat)

- SUPPORTED: WO-001 cause is inferred from which pages were flagged (12 of 12 two-tag pages, 0 of 9 one-tag pages); code not read.
- SUPPORTED: one site. No second site confirms either false reading.
- SPECULATIVE: merging robots tags can change noindex readings on the goldens; exit lists every change.
