// Probe result types (ADR-031, ADR-044), split from collectors.ts (max-lines);
// re-exported there.

/** Why a probe got no HTTP answer (ADR-044). 1.13.0 */
export type ProbeFailure = "nxdomain" | "timeout" | "refused" | "tls" | "other";

/**
 * One HTTP probe (ADR-031): HEAD, GET when HEAD is refused (405 / 501) or
 * fails; one retry on a transient status; a 403 is retried with a browser
 * user-agent and `browserRetest` keeps that answer. `null` = no HTTP answer
 * (DNS, connect or timeout failure). 1.9.0
 */
export type LinkProbe = {
  status: number;
  finalUrl: string;
  method: "HEAD" | "GET";
  browserRetest?: { status: number; finalUrl: string } | null;
} | null;
