# B28 — Coverage vs Semrush / Ahrefs + scope-rule fix · HEAVY (SINGLE: Opus 5.5)

Runs after B27 (STATE order B27 → B28). Inputs: this file, `fork/work-orders/WO-B28-001.md` … `WO-B28-005.md`, `WO-B28-090.md`, `fork/scripts/lib/external-audit.ts` (`SEMRUSH_MAP`), `fork/reports/B27.md`, `fork/reports/field-antiquecandleco.com-2026-11-28-b27.md`, `fork/ACCURACY.md` §0, `fork/FORK.md`.

## Why

- [Ken 2026-11-28] Check everything Semrush (and Ahrefs) check that matters; then review the plan against the architecture, make it flawless and optimized, execute.

## Plan review against the repo (chat, repo read at `a43290e`)

| v1 said                                              | Repo fact                                                                                                                                               | v2                                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Build a new coverage report from scratch             | `fork/scripts/lib/external-audit.ts` already holds `SEMRUSH_MAP` (B17): every Semrush issue → `ids()` / `skip(reason)` / `sa(upstream site-audit code)` | That map is the single source of truth; reconcile and prove it, do not create a parallel list   |
| Mixed content is an expected gap                     | SUPP-21 exists                                                                                                                                          | Proof row only                                                                                  |
| New check: page crawl depth                          | Mapped `sa("deep-page")` (upstream site audit)                                                                                                          | No new check; prove it reaches the fix list                                                     |
| New check: uncompressed pages / files                | Mapped `ids("P7-07")`                                                                                                                                   | No new check; prove P7-07 reads `content-encoding`, else extend P7-07                           |
| New check: encoding not declared · sitemap too large | Mapped `sa("head-tags (charset)")` · `ids("P3-12")`                                                                                                     | Proof rows only                                                                                 |
| Certificate check from the home-page fetch           | `NO_TLS`: the app runtime has no TLS handshake API; fetch just fails                                                                                    | Expired / wrong-name = start-check message (B27 WO-002); "expiring soon" via the sidecar (Node) |
| New check: internal nofollow                         | Mapped `skip("no handbook rule")` since B18 field test 2                                                                                                | Still added, as SUPP; the skip is overridden on Ken's order, with a revert phrase               |
| "No scoring-weight change"                           | SUPP findings are never scored (`registry-supp.ts` header, ADR-020)                                                                                     | New SUPP checks cannot move grades; grade Δ must be 0 from them                                 |
| Anchor `rel` may need a contract field               | `html-facts.ts` already stores `rel` on anchors; `contracts/collectors.ts` carries it                                                                   | No contract change for nofollow                                                                 |

## Inputs

- Semrush issue ids + titles (97): https://developer.semrush.com/api/v3/projects/site-audit/ . Definitions: https://www.semrush.com/kb/542-site-audit-issues-list
- Ahrefs issue names (about 68 of 170+, partial): https://help.ahrefs.com/en/collections/87920-site-audit
- App: `SEMRUSH_MAP`, `registry.json` (129), `registry-supp.ts` (SUPP-01…26), `checks/`, upstream site-audit checks (the `sa()` codes).
- Inclusion rule [Ken]: a check goes in only if it affects Google rankings, SEO or GEO. Target state [Ken 2026-11-24]: no longer missing things Semrush catches; not checking things it shouldn't; optimized and efficient.
- [Ken 2026-11-26] Nothing in a check is up to interpretation: black or white.

## Architecture rules (apply to every WO)

- A new or extended check is done only when all of these are updated together: `registry-supp.ts` (or the registry item's check file) · `registry-tags.json` · `registry-effect.json` · `checks/index.ts` · `SEMRUSH_MAP` / new `AHREFS_MAP` · the plain-language title + fix text the novice UI shows · finding category (ADR-029) · root-cause grouping (`checks/root-causes.ts`: a template-wide problem is one finding, not one per page) · a BadGEO seeded case (expected) and a GoodGEO clean pass.
- Extend the existing check file of the same family before adding a file (canonical cases → `canonical-form.ts`; link cases → `link-hygiene.ts` / `supp-links.ts`; sitemap cases → `url-inventory.ts`; head tags → `head-tags.ts`).
- Efficiency: zero new page or asset fetches. Every new rule reads data the run already holds (snapshots, `rel`, stored headers, redirect chains, link graph, JSON-LD). Only exception: WO-004, one sidecar call per host. Exit proves it: fetch count and total run time on the eight goldens within +2 % of `b27r113`.
- Deterministic only: no AI judgment in any B28 rule. Each rule has a true-case test and a false-case test at the check's public entry point (B20 prevention rule: red first, output in `fork/runs/b28/wo<NNN>-red.txt`).
- SUPP findings stay unscored. Grade Δ on the goldens = 0 unless a handbook-item check was extended; list each such change with its WO.
- Contracts: a field is allowed only where a WO names it (ADR + CONTRACTS_VERSION bump, both dialects).
- No change to `fork/handbook/` or `fork/research/`. Rules the handbook lacks are SUPP items marked "handbook candidate" in the report for the old Project.
- Replay: BadGEO 0 / 0, GoodGEO 0, finding-contract gate, goldens caught Δ ≥ 0. `pnpm types:check`, `lint`, `test`, `format:check` vs `fork/BASELINE.md`. B13 rules. No M1. Public repo: no personal data.

## Work orders

| WO         | Item                                                  | Detail                           |
| ---------- | ----------------------------------------------------- | -------------------------------- |
| WO-B28-001 | the map is complete and every "covered" row is proven | `fork/work-orders/WO-B28-001.md` |
| WO-B28-002 | close each GAP from WO-001                            | `fork/work-orders/WO-B28-002.md` |
| WO-B28-003 | SUPP-27 nofollow on internal links                    | `fork/work-orders/WO-B28-003.md` |
| WO-B28-004 | certificate                                           | `fork/work-orders/WO-B28-004.md` |
| WO-B28-005 | scope rule (round 3 lessons)                          | `fork/work-orders/WO-B28-005.md` |
| WO-B28-090 | Exit                                                  | `fork/work-orders/WO-B28-090.md` |

Order: WO-005 (scope, independent) → WO-001 → WO-002 → WO-003 → WO-004 → WO-090 (precision gate, in-app rerun of antiquecandleco.com, grade-spread, tag `handbook-v3.17.0`).

## Residual weaknesses (from the chat, 2026-11-28)

- SUPPORTED: Ahrefs list is partial (about 68 of 170+); the rest needs an export from inside Ahrefs.
- SUPPORTED: SUPP-27 and SUPP-28 are outside handbook v4.6 until the old Project adopts them.
- SUPPORTED: the `sa()` rows depend on upstream site-audit checks; a monthly upstream sync can change them. The new map test catches a removed code only if WO-001 adds an assertion per `sa()` code: add it.
- SPECULATIVE: WO-001 may find more gaps than listed; all go through WO-002 in this batch.
