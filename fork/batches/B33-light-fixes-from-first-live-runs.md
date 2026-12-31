# B33 — Fixes from the first live B32 runs · LIGHT (SINGLE: Opus 5.6)

GO (Ken, 2026-12-30: "Yeah, make the four fixes"). WO-001…004 were built and tested by the chat; this batch has only the exit left (WO-B33-090). It also closes WO-B32-090.
Inputs: this file, `fork/reports/B33.md`, `fork/reports/B32.md`, `fork/adr/ADR-047-suggestion-blocks-and-second-speed-part.md`, `fork/FORK.md`.

## Rules

- STATE protocol: never ask Ken; documented default + revert phrase in `fork/reports/B33.md` § Decisions.
- Unaffiliated sites: read only, normal pacing, no contact.
- Session checks: `pnpm types:check`, `lint`, `test`, `format:check`, sidecar tests, ops tests, map suite vs `fork/BASELINE.md`.

## Work orders

| WO  | What                                                                                                 | Status |
| --- | ---------------------------------------------------------------------------------------------------- | ------ |
| 001 | A "You may also like" block that Google cannot load is nice to have, not a must-fix (P3-20, P2-01)   | built  |
| 002 | AI step: a page is no longer lost to one unknown page type or a cut-off answer; the reason is logged | built  |
| 003 | Speed test: a second part measures what the first one's 20 minutes left over                         | built  |
| 004 | Sign-in check before the build; a stopped build says why (terminal, log, Windows message)            | built  |

### WO-B33-090 — exit (PC) — done run 126 (`fork/reports/B33.md` § Exit)

- Session checks against `fork/BASELINE.md`; BadGEO 0 / 0 (118 pages) and GoodGEO 0 with sidecar 4778.
- The whole-site before / after runs of B32 are done (chat, in the app, 2026-12-30; table in `fork/reports/B32.md`): do not repeat them.
- In-app Whole site run of wellnessforzebras.com (34 pages). Expected against `hb-12bb77d0`: same findings per rule; "AI did not read" 12 pages → 0. Any `handbook.map.unreadable` line in the app log: note its `problem` in the report; if one cause repeats, fix it (red test first).
- In-app Quick run (50 pages, leave out `/blogs/`) of antiquecandleco.com. Expected: no S1 "robots.txt blocks resources needed to render the page" on product pages, S3 "robots.txt hides a suggestions block" instead. If S1 stays, read the `missing` text of the finding and fix (red test first).
- Then wellnessforzebras.com once with `HANDBOOK_SIDECAR_MAX_RENDERS=5` (from WO-B32-090): same findings and faster → keep 5, else back to 3.
- Tag `handbook-v3.20.0` (B32 + B33); both reports completed; copy to `seo-app-exchange/from-code/`.

## Not in this batch (held list in the Project)

- Borderline speed readings measured three times, reuse of the browser's file answers, 8 AI calls at once, run cap by site size, resuming an interrupted run, AI step in batches of 20.
- WO-HELD-W1…W8, held list §8 and §9.
- M1 upstream sync (was due 2026-12-26): after this batch, never mixed in.
