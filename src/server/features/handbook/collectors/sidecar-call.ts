import type { z } from "zod";
import type {
  AxeRequest,
  LighthouseRequest,
  RenderRequest,
  TlsRequest,
} from "@/server/features/handbook/contracts/sidecar";
import type { HandbookDepth } from "@/server/features/handbook/contracts/exports";
import type { LighthouseScope } from "@/server/features/handbook/engine/depth";
import { createLimiter } from "./limiter";
import {
  CLIENT_TIMEOUT_MS,
  createSidecarGate,
  SIDECAR_TIMEOUT,
  UNIT_TIME_LIMIT,
  type Outcome,
} from "./sidecar-per-url";

type SidecarBody = RenderRequest | AxeRequest | LighthouseRequest | TlsRequest;

export type SidecarConfig = {
  url: string;
  token: string;
  /** Default `quick` (pre-B9 sampling). */
  depth?: HandbookDepth;
  /** `HANDBOOK_RENDER_CONCURRENCY`; clamped to 1…8, default 3. */
  concurrency?: number;
  /** `HANDBOOK_LIGHTHOUSE` at `full`; default `templates`. */
  lighthouse?: LighthouseScope;
  /** Time budget of one stage unit; default 20 min (tests shorten it). */
  unitMaxMs?: number;
};

/**
 * WO-B27-090: a unit stops starting calls 20 min after it began, so
 * the calls in flight (client timeout 120 s, one restart retry) end well
 * inside the 30-min workflow step limit. A step that times out is not
 * cancelled: its body kept rendering beside the retry and the run failed.
 */
export const UNIT_MAX_MS = 20 * 60_000;

const DEFAULT_CONCURRENCY = 3;
/**
 * The one sidecar call path of a collector set: every call goes through the
 * shared limiter and the timeout gate, and none starts past the running
 * unit's deadline (`startUnit` at the start of each collect; stages run one
 * unit at a time). A unit that collects several times (the render stage's
 * browser-only pages) passes its own `deadline`, so its time never starts over.
 */
export function createSidecarCall(config: SidecarConfig) {
  const want = config.concurrency ?? DEFAULT_CONCURRENCY;
  const limit = createLimiter(
    Number.isInteger(want) && want >= 1
      ? Math.min(want, 8)
      : DEFAULT_CONCURRENCY,
  );
  const gate = createSidecarGate(config.url);
  // Set at the start of each collect: stages run one unit at a time.
  let unitDeadline = Infinity;
  const startUnit = (deadline = Infinity) => {
    unitDeadline = Math.min(
      deadline,
      Date.now() + (config.unitMaxMs ?? UNIT_MAX_MS),
    );
  };
  const sidecar = <T extends z.ZodTypeAny>(
    path: keyof typeof CLIENT_TIMEOUT_MS,
    body: SidecarBody,
    schema: T,
  ) =>
    gate(() =>
      limit(
        async (): Promise<Outcome<z.output<T>>> =>
          Date.now() >= unitDeadline
            ? { ok: false, reason: UNIT_TIME_LIMIT }
            : call(config, path, body, schema),
      ),
    );
  return { sidecar, startUnit };
}

async function call<T extends z.ZodTypeAny>(
  config: SidecarConfig,
  path: keyof typeof CLIENT_TIMEOUT_MS,
  body: SidecarBody,
  schema: T,
): Promise<Outcome<z.output<T>>> {
  try {
    const res = await fetch(`${config.url.replace(/\/$/, "")}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS[path]),
    });
    if (res.status === 504) return { ok: false, reason: SIDECAR_TIMEOUT };
    if (!res.ok)
      return {
        ok: false,
        reason: `sidecar ${path} ${res.status}: ${(await res.text()).slice(0, 200)}`,
      };
    const parsed = schema.safeParse(await res.json());
    if (!parsed.success)
      return { ok: false, reason: `sidecar ${path} response failed K3 schema` };
    return { ok: true, value: parsed.data as z.output<T> };
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError")
      return { ok: false, reason: SIDECAR_TIMEOUT };
    return {
      ok: false,
      reason: `sidecar ${path} unreachable: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
