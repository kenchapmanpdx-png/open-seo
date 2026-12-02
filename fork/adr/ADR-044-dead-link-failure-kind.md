# ADR-044: an outbound link with no answer says why; "name does not exist" twice is dead

- Status: accepted (B30 run 120, WO-B30-005; addendum `fork/batches/B30-addendum-run-the-list.md` §1).
- Contracts: `ProbeFailure` (`nxdomain` | `timeout` | `refused` | `tls` | `other`), optional `OutboundData.links[].failure`. `CONTRACTS_VERSION` 1.12.0 → 1.13.0. No K3 change; the sidecars are rebuilt only because the app refuses a sidecar on another contracts version. Stored as part of the collected JSON: no migration. Runs before 1.13.0 have no `failure` and read as before.
- Revert phrase: "unreachable is not dead".

## Context

B26 WO-006 made every outbound link with no HTTP answer "not confirmed dead": from one machine the probe could not tell a name that does not exist from a timeout. B26 and B29 left the split open because `LinkProbe` had no field for it.

## Decision

1. **One derivation point.** `collectors/probe.ts` names the failure of each fetch that threw: timeout (`TimeoutError` / `AbortError` / `ETIMEDOUT`), refused (`ECONNREFUSED`), TLS (certificate / handshake errors), else `other`. A probe whose fetches all failed reports the last kind.
2. **DNS decides `nxdomain`.** For an outbound probe (`probeLink`) that ended `other`, one DNS-over-HTTPS question (the public resolver the upstream URL policy already uses). Only a definite NXDOMAIN (`Status` 3) counts; a resolver error, timeout or any other answer is "not known missing". Internal link targets and resources (`probeUrl`) do not ask: P5-13 is the only reader.
3. **Checked twice.** The outbound collector already probes a no-answer link again ≥ 30 s later (WO-B26-006). `failure` is `nxdomain` only when both probes got it; otherwise the other probe's kind.
4. **P5-13.** `nxdomain` → dead ("DNS says the host name does not exist (checked twice, ≥ 30 s apart)"). Every other kind stays on the "not confirmed dead" info line, with the kind shown. 404 / 410 / 5xx and the no-domain rule are unchanged; 999 stays info (WO-B30-002).

## Alternatives

- Make `LinkProbe` an object for failures too: every reader of internal targets and resources changes, and stored `null` probes need a reader shim, for a field only P5-13 uses.
- Read the DNS error code from `fetch` only: Node says `ENOTFOUND` for both NXDOMAIN and a resolver that did not answer, and workerd does not expose it; a direct NXDOMAIN answer is the deterministic signal.
- Treat a single NXDOMAIN as dead: a short DNS outage at the registrar would open findings; the second look ≥ 30 s later is already paid for.
