import { describe, expect, it } from "vitest";
import { context, ORIGIN, statusOf } from "./check-test-fixtures";
import { contractViolation } from "../engine/contract-violation";
import { REGISTRY } from "../registry";
import { certificateCheck, securityHeadersCheck } from "./security-headers";

const registry = new Map(REGISTRY.map((e) => [e.id, e]));
const FULL: [string, string][] = [
  ["content-type", "text/html"],
  ["strict-transport-security", "max-age=31536000"],
  [
    "content-security-policy-report-only",
    "default-src 'self'; frame-ancestors 'none'",
  ],
  ["x-content-type-options", "nosniff"],
  ["referrer-policy", "strict-origin-when-cross-origin"],
  ["permissions-policy", "camera=()"],
];

function run(headers: [string, string][]) {
  return securityHeadersCheck.run(
    context({
      headers: {
        status: "ok",
        responses: [{ url: `${ORIGIN}/`, status: 200, headers }],
      },
    }),
  );
}

describe("headers.security-by-value", () => {
  it("passes a full set and records a report-only CSP as its state, not as missing", async () => {
    const result = await run(FULL);
    expect(result.findings).toEqual([]);
    expect(result.statuses.find((s) => s.itemId === "P8-05")?.note).toContain(
      "CSP report-only",
    );
  });

  it("judges values: HSTS max-age=0 is present but open", async () => {
    const result = await run(
      FULL.map(([k, v]) =>
        k === "strict-transport-security" ? [k, "max-age=0"] : [k, v],
      ),
    );
    expect(result.findings.map((f) => f.title)).toEqual([
      "HSTS max-age is 0 (HSTS disabled)",
    ]);
    expect(statusOf(result, "P8-05")).toBe("OPEN");
  });
});

const cert = (validTo: string, protocol = "TLSv1.3") =>
  certificateCheck.run(
    context({
      certificate: {
        status: "ok",
        host: "example.com",
        validTo,
        subject: "example.com",
        altNames: ["example.com"],
        protocol,
        readAt: "2026-11-28T12:00:00.000Z",
      },
    }),
  );

describe("headers.certificate (SUPP-28)", () => {
  it("a certificate with 14 days or less left is an S2 finding", async () => {
    const result = await cert("2026-12-12T12:00:00.000Z");
    expect(result.findings.map((f) => [f.severity, f.title])).toEqual([
      ["S2", "HTTPS certificate expires in 14 days"],
    ]);
  });

  it("more than 14 days left: no finding", async () => {
    const result = await cert("2026-12-13T12:00:00.000Z");
    expect(result.findings).toEqual([]);
    expect(statusOf(result, "SUPP-28")).toBe("PASS");
  });

  it("a protocol below TLS 1.2 is an S4 finding", async () => {
    const result = await cert("2027-06-01T00:00:00.000Z", "TLSv1.1");
    expect(result.findings.map((f) => [f.severity, f.title])).toEqual([
      ["S4", "HTTPS uses an old protocol (TLSv1.1)"],
    ]);
    expect(contractViolation(certificateCheck, result, registry)).toBeNull();
  });

  it("certificate not read (no sidecar): N/A with the reason", async () => {
    const result = await certificateCheck.run(context({}));
    expect(statusOf(result, "SUPP-28")).toBe("NA");
    expect(result.statuses[0]?.note).toBe("certificate not read: test");
  });
});
