# ADR-045 — SUPP-20 resource cap stored with the run coverage

Status: accepted (B31 WO-B31-012, run 125, 2026-12-08). Contracts 1.13.0 → 1.14.0 (additive, no K3 change).

## Context

SUPP-20 (broken images, stylesheets, scripts) checks at most 300 unique resource URLs, most-used first (`collectors/resources.ts`, `MAX_RESOURCES`). SUPP rules get no item-status row (ADR-020), so the scope line "N resource URL(s) checked (found M, cap 300)" built by `checks/resource-status.ts` was never stored; on nwpersonaltraining.com the run page gave no sign that part of the site's resources went unchecked (held list 6.5).

## Decision

- `Coverage.resourcesCap?: { found, checked }` (contracts/collectors.ts) and `run.coverage.resourcesCap` in the report JSON (contracts/exports.ts, `resourcesCapSchema`). Set by `runCoverage` only when `found > checked`.
- Stored in `handbook_run.coverage_extra` with the other report-only extras (ADR-040); no migration.
- The run page and the runs list show one note through `capNotes`: "Broken-file check (images, CSS, scripts) stopped at its cap: 300 of N resource URLs checked, most-used first; the other K were not checked." No severity, no grade effect.

## Alternatives

- An item-status row for SUPP-20: rejected, ADR-020 keeps SUPP rules out of the item table and the grade.
- Raising the cap: out of scope; the cap protects run time and the 1 request / s per-host pacing.

## Consequences

- Runs before 1.14.0 show no note (field absent).
- `runCoverage` moved to the leaf module `services/runCoverage.ts` (no database import) so it is testable at its entry point.
