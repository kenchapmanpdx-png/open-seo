# B30 addendum: go on the held list (HEAVY)

From: Project chat, 2026-12-01 17:23 PT. For: Claude Code in `~/open-seo` (`ken/main`).
Owner order 2026-12-01: "we can resume B30. And everything else that needs to be done" = the go phrase "run the list".
Reads with: `fork/batches/B30-light-field-test-4.md` (WO-B30-001…004, 090 unchanged except where stated here).
STATE protocol: never ask Ken; documented default + revert phrase. Token window: Ken's usage resets about 2026-12-02 03:00 PT; order work so code WOs and the apexhm.com rerun finish first.

## 0. What to do

1. `git pull` on `ken/main`.
2. `fork/STATE.md`: remove the "HOLD (Ken 2026-11-30)" text from `next_action`; batch class HEAVY (WO-B30-005 changes a contract). Override of the B30 batch file line "No contract, schema or migration change … ESCALATE": applies to WO-B30-005 only. Every other contract change still ESCALATES.
3. Create `fork/work-orders/WO-B30-005.md`, `WO-B30-006.md`; queue rows before WO-B30-090. Commit + push.
4. Stash "B30 run 120 partial" (WO-B30-001 robots tags): write the WO-001 red test first. Apply the stash only if the red test goes green with it and the code meets the B20 rules (one derivation point, guards). Otherwise redo WO-001 from scratch. Keep the stash until the B30 exit passes; drop it after.
5. HEAVY batch start steps as usual (rebase only if `fork/MAINTENANCE.md` says one is due; M1 next due 2026-12-26). `ops maint on`, start the build the usual way.
6. Exit: as in the batch file, plus §3 below. Tag by HEAVY numbering (`handbook-v3.18.0`), not `v3.17.2`.

## 1. WO-B30-005: dead links — "domain does not exist" vs timeout (contract change)

- Source: B26 WO-006, B29 WO-004 ("P5-13 DNS split still open"), to-do 21.
- Today an unreachable outbound link reads "not confirmed dead" whatever the cause.
- Fix: add a failure-kind field to the `LinkProbe` contract (values at least: `nxdomain`, `timeout`, `refused`, `tls`, `other`), filled at the one place link probes are made. `nxdomain` (DNS says the name does not exist, checked twice) → dead, P5-13 opens. Every other kind → existing info line "not confirmed dead", with the kind shown.
- Contract version bump, migration if stored, per HEAVY rules. Stored runs without the field read as today.
- Guards: NXDOMAIN fixture opens P5-13; timeout fixture opens nothing; 404 still opens; 999 (WO-B30-002) still info.
- Revert phrase: "unreachable is not dead".

## 2. WO-B30-006: oversized own images

- Red case (CONFIRMED in the Frog export + live): apexhm.com, 2 of the site's own images at 134 kB and 178 kB. Frog reports them; the app opens nothing.
- Conflict to settle from the code first: the B30 batch file (WO-004 skip reason) says the app has an image-weight rule with its own threshold; the chat's backlog says the app has no finding for it. Read the code. If a rule exists, set its line to 100 kB transfer size for the page's own images (same site or its own CDN host). If none exists, add one at low severity. Lazy-loaded below-the-fold images count; third-party images do not.
- `FROG_MAP`: move "Images: Over 100 kB" from `skip` to the rule's id.
- Guards: 99 kB opens nothing; 101 kB own image opens; 500 kB third-party image opens nothing.
- Revert phrase: "no image size check".

## 3. Field round at exit (no new code; one report `fork/reports/field-round-b30-<date>.md`)

Run in this order; anything not finished stays an open row in the report with its reason.
| # | Check | Done when |
|---|---|---|
| 3.1 | apexhm.com rerun (WO-B30-090): both false readings gone; still reported: www → 302, empty `tel:` on /contact/, H1 missing 19 pages, 0 `<main>`; P3-10 opens for `/funnels/`; new 005 / 006 findings checked live | Each item true / false with URL |
| 3.2 | apexhm.com `{STATE ABB}` placeholder finding: open the live `/our-team/` page (rendered DOM, not only body text) | Verdict TRUE / FALSE; if FALSE, class fix only if deterministic and small, else open row |
| 3.3 | antiquecandleco.com rerun on the new build (stored run `520f3f66` predates B29 and holds 3 false readings fixed since). Confirms the hard page limit on a real capped site | Pages read ≤ limit; the 3 false readings gone; one cap line |
| 3.4 | Round 3 app-only findings checked live: evolvedmechanical.com 60, antiquecandleco.com 82 (use the 3.3 run for antiquecandleco) | Each TRUE / FALSE; false ones get a class fix in this batch when deterministic and inside the light rules, else open rows |
| 3.5 | SUPP-27 internal nofollow: has never fired on a real site | Verdict: works (fixture + one live page with internal nofollow if one is found) or bug |
| 3.6 | whyracingevents.com reference findings F07 / F18 | New verdict each |
| 3.7 | nwpersonaltraining.com 300-resource cap note not visible in stored rows | Cause + fix if small, else open row |
| 3.8 | B27 "read as a browser / short crawler name" fallback | Record whether any run in this round needed it |

## 4. Exit copies

Copy `fork/reports/B30.md`, `fork/reports/field-apexhm.com-<date>.md`, `fork/reports/field-round-b30-<date>.md` to `seo-app-exchange/from-code/`.

## 5. Not in this batch (stay on the held list; join only on Ken's phrase)

"store the shown scope count", "add click depth", "add the Semrush length checks", AI-judged findings in their own section, the 4 Frog checks skipped on purpose (except Over 100 kB, now mapped).
