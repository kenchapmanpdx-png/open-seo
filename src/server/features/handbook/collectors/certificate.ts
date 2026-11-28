import type { z } from "zod";
import type { Collector } from "@/server/features/handbook/contracts/collectors";
import {
  tlsResponseSchema,
  type TlsRequest,
} from "@/server/features/handbook/contracts/sidecar";
import type { Outcome } from "./sidecar-per-url";

type TlsCall = (
  path: "/tls",
  body: TlsRequest,
  schema: typeof tlsResponseSchema,
) => Promise<Outcome<z.output<typeof tlsResponseSchema>>>;

/**
 * WO-B28-004 (ADR-042): one sidecar `/tls` call for the run's canonical
 * host (the origin the start check settled on). Plain-HTTP site or a failed
 * call → unavailable with the reason; SUPP-28 then reads N/A, never a
 * failed run.
 */
export function createCertificateCollector(
  sidecar: TlsCall,
): Collector<"certificate"> {
  return {
    key: "certificate",
    dependsOn: [],
    async collect(ctx) {
      const origin = new URL(ctx.origin);
      if (origin.protocol !== "https:")
        return { status: "unavailable", reason: "site is not on HTTPS" };
      const host = origin.hostname;
      const res = await sidecar("/tls", { host }, tlsResponseSchema);
      if (!res.ok) {
        ctx.log("handbook.certificate.failed", { host, reason: res.reason });
        return { status: "unavailable", reason: res.reason };
      }
      return {
        status: "ok",
        host,
        ...res.value,
        readAt: new Date().toISOString(),
      };
    },
  };
}
