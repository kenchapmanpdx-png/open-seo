# ADR-041: render runs in page batches; a sidecar unit has a time budget; unrendered pages are stated

- Status: accepted (B27 run 112, WO-B27-090)
- Contracts: additive optional fields `RenderData.unrendered`, `Coverage.unrendered` / report `run.coverage.unrendered` (`unrenderedSchema`: url, reason), stored in `handbook_run.coverage_extra` (ADR-040 §5). Not K3; `CONTRACTS_VERSION` stays 1.11.0 (ADR-036 / ADR-039 / ADR-040 precedent).

## Context

antiquecandleco.com in-app rerun `5fe26983` (run 111) failed: `WorkflowTimeoutError: Execution timed out after 1800000ms`. From the stored stage rows:

| Unit     | Started  | Finished | Attempt | Note                                         |
| -------- | -------- | -------- | ------- | -------------------------------------------- |
| render 0 | 14:14:42 | —        | 1       | step timed out at 30 min                     |
| render 0 | 14:45:17 | 14:54:49 | 2       | row marked done                              |
| run      |          | 15:15:17 | —       | failed = 14:45:17 + 30 min (attempt 2 limit) |

All 287 live pages (two renders each, plus effect renders) ran in one workflow step. The same site's render took 6.4 min (run 216d73b6) and 26.4 min (run cd196d74): sidecar stalls (90 s deadline, restart) decide the time, not the page count alone. A Workflows step that times out is not cancelled. Attempt 1's body kept rendering beside attempt 2, doubling the sidecar load (the stalls and ~364 % CPU seen), and attempt 1 is what marked the shared row done at 14:54; attempt 2 then ran out its own 30 min and the run failed with 0 findings. The sidecar image tag reads 1.2.1 but `/health` answers 1.3.1: the tag is a stale name, not the cause.

## Decision

1. **Render page batches.** `planBatches` gives render one batch per 50 live pages (`RENDER_BATCH_SIZE`). A batch renders the next 50 pages no earlier batch tried and re-emits the earlier batches' pages (stage outputs merge last-wins, as Lighthouse `all` does). The robots-blocked effect budget counts the effects earlier batches already measured. Quick depth stays one effective batch (later ones return the earlier output).
2. **Unit time budget.** Every sidecar call (render, axe, Lighthouse) checks the running unit's deadline when its limiter slot opens: past 20 min from the start of the collect, it is not started and reads `render time limit`. Calls in flight end inside the 30-min step limit (client timeout 120 s, one restart retry), so a unit never times out and never leaves a body running beside its retry.
3. **Stated, never silent.** The render output lists every live page it did not read with the reason (`render time limit`, or the sidecar's per-page failure such as `sidecar timeout`, `render HTTP 403 (no-JS 403)`). Pages the time limit stopped are tried again by the next batch; only the last batch's list stands. The run stores the list in `coverage.unrendered`; the run page shows "Not rendered in a browser: N pages (reason counts); checks that need the rendered page skip them: …" with the first 10 URLs, the stored report keeps all of them.

## Alternatives

- **Raise the step timeout.** Rejected: the render time on one site already ranged 6–30+ min; any fixed limit can be passed, and a passed limit still leaves a running body beside the retry.
- **Cancel the timed-out body.** Not available: the Workflows runtime does not abort a step body on timeout.
- **Lower render concurrency.** Rejected as the fix: it makes every run slower and does not bound a stalled run.
- **Drop the no-JS render for most pages.** Rejected here: changes what checks read (raw vs no-JS); a separate accuracy decision.

## Residual

- Axe and Lighthouse pages the time limit stopped are logged and missing from their output; the run page states only unrendered pages. Axe reads every live page in one unit (8.7–11.1 min on 287 pages); batch it the same way if it nears the budget.
- A step body that still times out (budget passed by a call that ignores its client timeout) can mark its shared stage row done; the row has no attempt check.

## Addendum (run 113): post-load size wait

The 101 unrendered pages of run 33c859dc (86 "sidecar /render unreachable: Network connection lost", 15 "sidecar timeout") had one cause. Pages loaded in about 2 s, but the render then waited on `Request.sizes()` for every request without a byte count from Resource Timing. On this site Pinterest and Google Ads conversion fetches never finish their response, so `sizes()` never resolved and the render ran into its 90 s sidecar deadline. Two deadline misses within 10 min trip the sidecar's stall exit (WO-B12-003), and the exit drops every render in flight: that is the "connection lost" group. The sidecar log for the run shows the stall exit every few minutes from 15:46 to 16:09.

Decision: the size lookup waits at most 3 s in total after load and scroll (`SIZES_WAIT_MS`, one shared cut-off); a request still unfinished then has an unknown size (`transferBytes: null`, as for an aborted or failed request). Guard: `fork/sidecar/render.test.ts` (a page whose fetch after load never finishes must render in under 15 s with that request's size null). Not changed: the stall exit itself (it still protects against a hung browser) and the beacon block list (the class is any request that never finishes, not a host).
