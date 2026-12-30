# ADR-046 — One browser visit per page; the report says what it could not check

Status: accepted (B32, 2026-12-30). Contracts 1.14.0 → 1.15.0 (K3 change: both sidecars need a rebuild). Sidecar 1.4.0 → 1.5.0.

## Context

- A full run opened every page three times (JavaScript on, off, axe). Browser work was over half of a run.
- Render batches (ADR-041) multiplied counts: media weight added once per batch, pages listed twice, "not followed" × batches.
- One optional step that failed twice (speed, accessibility, AI) failed the whole run. One evidence upload that failed threw away every page rendered so far. A step that timed out kept running and could write over its retry.
- Gaps were silent: pages axe did not reach, AI calls that failed, a speed test without a reading (counted as good), the 1.14.0 resource cap note (dropped by the run summary schema).

## Decision

- `/render` takes `axe: true`: axe runs on the same page load after every other fact was taken. The JS-off view is opened only where a check quotes it (first sample per template, hidden text, word or form differences); elsewhere the server HTML stands in and `noJs.opacityZeroWords` is absent. Quick runs keep the separate, scrolled `/axe` visit. `/axe` blocks analytics and media like `/render` (ADR-021).
- Lighthouse runs the performance category only, no full-page picture. Its load wait stays 45 s: with 20 s a layout shift 25 s in, on a page with a never-ending request, went unseen.
- Bot comparison is its own crawl unit: 4 fetches in flight, one per bot, same 300 ms spacing, results in plan order, 20-min limit (the largest plan needs about 12).
- One time budget per unit (`CollectorContext.deadline`, 20 min) for render passes, browser-only pages, media sizes, link and resource probes.
- An optional step that fails twice is skipped; crawl, checks and report still fail the run. A later batch that failed never replaces an earlier good one. A try that ends after its retry or skip writes nothing. One page whose evidence cannot be saved fails alone.
- `Coverage.gaps`: `{ what, reason, count, urls? }`, stored in `coverage_extra`, one line each on the run page, runs list and exports (`engine/coverage-gaps.ts`). `coverageExtraSchema` is the one shape for report JSON, `coverage_extra` and the run summary.
- P7-08 / P7-09: a run without LCP or CLS never counts as good; no reading at all → BLOCKED.

## Alternatives

- Lighthouse 20 s wait: about 30 s saved per speed test on sites with a never-ending request, but a lost true finding. Rejected.
- Resumable bot comparison batches: not needed, the plan fits one unit.
- Median of three for borderline speed readings, AI calls 8 at once, longer run cap, resuming an interrupted run: held (list §10).

## Consequences

- axe no longer sees pop-ups a tag manager injects (tag hosts are blocked on every visit).
- Runs before 1.15.0 have no gaps field and show no such line.
- An app and a sidecar of different contract versions do not work together (`sidecar-config.ts`): rebuild both.
