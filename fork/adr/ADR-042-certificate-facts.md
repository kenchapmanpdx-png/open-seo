# ADR-042: certificate facts come from the sidecar; the start check names the fault

- Status: accepted (B28 runs 114–115, WO-B28-004). Run 114: sidecar endpoint and start-check messages. Run 115: collector `certificate` (rides the `axe` stage unit; `readAt` stored so days left replay the same) and SUPP-28 check `headers.certificate`.
- Contracts: K3 `POST /tls` (`tlsRequestSchema`, `tlsResponseSchema`), collector `certificate` (optional). `CONTRACTS_VERSION` 1.11.0 → 1.12.0; sidecar 1.3.1 → 1.4.0 (the app refuses a sidecar on another contracts version, so both sidecars are rebuilt with the bump).

## Context

Semrush 27 (certificate expiration), 28 (old protocol), 29 (wrong name) and 42 (insecure ciphers) were `skip(NO_TLS)`: the Workers runtime has no TLS handshake API; a bad certificate only makes `fetch` fail. B27 WO-002 turned that failure into a start-check message, but one message for every certificate fault.

## Decision

1. **Start check.** Node / undici codes split the message: `CERT_HAS_EXPIRED` → "certificate has expired"; `ERR_TLS_CERT_ALTNAME_INVALID` → "certificate is for another name"; any other certificate error keeps "HTTPS certificate problem". The run does not start; the message is the result (no finding).
2. **Sidecar `/tls`.** The sidecar (Node) opens one `node:tls` connection to the host on 443 with SNI and without chain verification, and returns `validTo`, subject CN, DNS altNames and the negotiated protocol. The host goes through the same private-address guard as `/render`. No browser slot; 10 s timeout.
3. **SUPP-28** (next run): one call per run for the canonical host. ≤ 14 days to `validTo` → S2; protocol below TLS 1.2 → S4 info. Sidecar off or endpoint error → item N/A with the reason, never a failed run. Unscored (ADR-020).

## Alternatives

- Read the certificate in the app: no API in the runtime (`NO_TLS`).
- Third-party certificate lookup (crt.sh, SSL Labs): an outside service per run, slow and rate-limited; the sidecar is already local.
- Ciphers (Semrush 42): needs a scan of every suite; the negotiated protocol is the deterministic part kept.
