# B29 — Page-limit cleanup · LIGHT (SINGLE: Opus 5.5)

Runs after B28 (STATE order B28 → B29). Inputs: this file, `fork/work-orders/WO-B29-001.md` … `WO-B29-004.md`, `WO-B29-090.md`, `fork/reports/B28.md`, ADR-040 (scope) + addenda, `fork/FORK.md`.
Source: Project chat 2026-11-28 19:55 PT (`seo-app-exchange/from-chat/2026-11-28-1955-b29-limit-cleanup.md`). Owner order 2026-11-28: "do the cap cleanup".

## Why

- In-app run `hb-520f3f66-5c13-4d0b-8120-ab6ac19cb227` (antiquecandleco.com, B28 exit) read every in-scope sitemap page (476 of 476), yet the past-checks list says "results are incomplete" and quotes two limits; the run read 505 pages against a 500 limit; the scope count was 477 before the run and 476 after. The result is sound; the defects are wording and counting.

## Evidence (app on the PC, 2026-11-28 19:40 PT)

- Check a site, before the run: "The sitemap lists 608 pages; the page limit is 500. Automatic core scope: leave out /blogs/ (131), so 477 pages are in scope."
- Run page: "Scope: 476 of 608 sitemap pages; left out /blogs/ (131); page limit 500." · "Page limit 500 reached: 505 pages read; 36 discovered URLs not followed; 1119 parameter variants of …" · "Site-wide findings are based on 476 of 476 in-scope sitemap pages." · "help.antiquecandleco.com, wholesale.antiquecandleco.com not read: main host only."
- Past checks list (Handbook page), same run: "Handbook stopped at its page or time limit: 505 pages read; results are incomplete." · "Site audit stopped at its 500-page limit (Handbook read 505 pages)." · "Sections left out: /blogs/."

## Rules

- LIGHT batch: no contract, DB schema or migration change (FORK.md § Never). A WO that would need one → `ESCALATE` with the reason.
- STATE protocol: never ask Ken; documented default + revert phrase in the report.
- No goldens replay unless a WO changes which pages are read (WO-002 may: then replay only the capped goldens).
- Each WO confirms its cause from code / stored data first; red test before the fix (output in `fork/runs/b29/wo<NNN>-red.txt`).
- Do not rerun antiquecandleco.com in the app for this batch.
- Session checks: `pnpm types:check`, `lint`, `test`, `format:check` vs `fork/BASELINE.md`.

## Work orders

| WO         | Item                                        | Detail                           |
| ---------- | ------------------------------------------- | -------------------------------- |
| WO-B29-001 | one cap message everywhere                  | `fork/work-orders/WO-B29-001.md` |
| WO-B29-002 | read count never exceeds the limit silently | `fork/work-orders/WO-B29-002.md` |
| WO-B29-003 | scope count is the same before and after    | `fork/work-orders/WO-B29-003.md` |
| WO-B29-004 | housekeeping from B28                       | `fork/work-orders/WO-B29-004.md` |
| WO-B29-090 | Exit                                        | `fork/work-orders/WO-B29-090.md` |

Order: WO-002 (it changes the counts WO-001 words) → WO-003 → WO-001 → WO-004 → WO-090 (tag `handbook-v3.17.1`).

## Residual weaknesses (from the chat)

- SUPPORTED: causes in WO-001…003 are read from the page text, not from the code; each WO confirms first.
- SPECULATIVE: WO-002 may change which 5 pages are read on a capped site; findings on those pages can move.
