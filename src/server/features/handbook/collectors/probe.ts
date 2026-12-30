import type {
  CollectorContext,
  LinkProbe,
  ProbeFailure,
  SafeFetch,
} from "@/server/features/handbook/contracts/collectors";
import { pastDeadline } from "./limiter";
import { dnsNameMissing } from "@/server/features/handbook/engine/dns-name";
import {
  type RetryPolicy,
  sleep,
  withRetry,
} from "@/server/features/handbook/engine/transient-retry";

/**
 * Shared URL probe (ADR-031) for outbound links, un-crawled internal link
 * targets and page resources: HEAD, GET when HEAD fails or answers ≥ 400, one retry after 2 s on a transient status. A 403 for a non-browser
 * user-agent is retried once as a browser (`browserRetest`). `null` = no
 * HTTP answer (DNS, connect or timeout failure).
 */
export const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
/**
 * Probe retry policy (ADR-035 (c)): a site's own server, so one retry after
 * 2 s on 429 / 502 / 503 / 504 or no answer, never a burst.
 */
const TRANSIENT = new Set([429, 502, 503, 504]);
const PROBE_RETRY: RetryPolicy<Answer | Failed> = {
  tries: 2,
  retryable: (a) => "failure" in a || TRANSIENT.has(a.status),
  wait: () => sleep(2000),
};

/** Per-host request spacing, adjusted by each answer's status. */
type Pace = {
  wait: (url: string) => Promise<void>;
  answered: (url: string, status: number) => void;
};

/** Slowest spacing 429s can push a host to. */
const MAX_INTERVAL_MS = 4000;
/** Answers without a 429 before a slowed host's spacing halves. */
const CLEAN_ANSWERS_TO_SPEED_UP = 10;

/**
 * Per-host pacer: each request on a host waits for its own slot. 300 ms =
 * the page crawl's own per-host spacing (safeFetch); was 1 s, which made the
 * probes of a site's own assets the longest crawl unit (WO-B20-005 / 012).
 * A 429 slows that host: 1 s, then doubling up to 4 s; every 10 answers
 * without one halve it again, down to the base (run 97: salonvata.com
 * answered 78 link and 91 resource probes with 429 at a fixed 300 ms; a
 * fixed 4 s after the first 429 tripled its probe time).
 */
export function hostPacer(intervalMs = 300): Pace {
  const next = new Map<string, number>();
  const hosts = new Map<string, { interval: number; clean: number }>();
  const state = (url: string) => {
    const host = new URL(url).host;
    const found = hosts.get(host);
    if (found) return { host, s: found };
    const fresh = { interval: intervalMs, clean: 0 };
    hosts.set(host, fresh);
    return { host, s: fresh };
  };
  return {
    async wait(url) {
      const { host, s } = state(url);
      const now = Date.now();
      const slot = Math.max(now, next.get(host) ?? 0);
      next.set(host, slot + s.interval);
      await sleep(slot - now);
    },
    answered(url, status) {
      const { host, s } = state(url);
      if (status === 429) {
        s.interval = Math.min(MAX_INTERVAL_MS, Math.max(1000, 2 * s.interval));
        s.clean = 0;
        next.set(host, Math.max(next.get(host) ?? 0, Date.now() + s.interval));
      } else if (
        s.interval > intervalMs &&
        ++s.clean >= CLEAN_ANSWERS_TO_SPEED_UP
      ) {
        s.interval = Math.max(intervalMs, s.interval / 2);
        s.clean = 0;
      }
    },
  };
}

type Answer = { status: number; finalUrl: string; method: "HEAD" | "GET" };
/** No HTTP answer; `nxdomain` is decided once per probe, from DNS (ADR-044). */
type Failed = { failure: Exclude<ProbeFailure, "nxdomain"> };

/** Where and how one probe goes. */
type Target = { fetcher: SafeFetch; pace: Pace; url: string };

/** The error's own code, or the one on its `cause` (undici / workerd). */
const errorText = (error: unknown) => {
  const cause = error instanceof Error ? error.cause : undefined;
  const code =
    cause && typeof cause === "object" && "code" in cause
      ? String(cause.code)
      : "";
  return `${String(error)} ${code} ${cause instanceof Error ? cause.message : ""}`;
};

/** Failure kind of one fetch that threw (ADR-044); DNS is asked later. */
function failureOf(error: unknown): Failed["failure"] {
  if (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  )
    return "timeout";
  const text = errorText(error);
  if (/ECONNREFUSED|refused/i.test(text)) return "refused";
  if (/CERT|TLS|SSL|handshake/i.test(text)) return "tls";
  if (/ETIMEDOUT|timed? ?out/i.test(text)) return "timeout";
  return "other";
}

async function fetchAnswer(
  ctx: CollectorContext,
  { fetcher, pace, url }: Target,
  userAgent: string | undefined,
  method: "GET" | "HEAD",
): Promise<Answer | Failed> {
  await pace.wait(url);
  try {
    const res = await fetcher(url, { userAgent, method });
    pace.answered(url, res.status);
    return { status: res.status, finalUrl: res.finalUrl, method };
  } catch (error) {
    ctx.log("handbook.probe.fetch_failed", {
      url,
      method,
      error: String(error),
    });
    return { failure: failureOf(error) };
  }
}

export async function fetchOnce(
  ctx: CollectorContext,
  target: Target,
  userAgent: string | undefined,
  method: "GET" | "HEAD",
): Promise<Answer | null> {
  const answer = await fetchAnswer(ctx, target, userAgent, method);
  return "failure" in answer ? null : answer;
}

async function attempt(
  ctx: CollectorContext,
  target: Target,
  userAgent: string | undefined,
): Promise<Answer | Failed> {
  const once = async () => {
    const head = await fetchAnswer(ctx, target, userAgent, "HEAD");
    // HEAD is trusted only for success / redirect; some servers answer
    // HEAD with 404 or 405 for a URL GET serves (Google Maps JS).
    if (!("failure" in head) && head.status < 400) return head;
    return fetchAnswer(ctx, target, userAgent, "GET");
  };
  let first: Answer | undefined;
  const last = await withRetry(async () => {
    const answer = await once();
    if (!("failure" in answer)) first ??= answer;
    return answer;
  }, PROBE_RETRY);
  return "failure" in last ? (first ?? last) : last;
}

/** One probe: the answer (with a 403 browser retest), or why there was none. */
async function probeOnce(
  ctx: CollectorContext,
  target: Target,
  userAgent: string | undefined,
): Promise<{ probe: LinkProbe; failure: Failed["failure"] | null }> {
  const answer = await attempt(ctx, target, userAgent);
  if ("failure" in answer) return { probe: null, failure: answer.failure };
  if (answer.status !== 403 || userAgent === BROWSER_UA)
    return { probe: answer, failure: null };
  const retest = await attempt(ctx, target, BROWSER_UA);
  return {
    probe: {
      ...answer,
      browserRetest:
        "failure" in retest
          ? null
          : { status: retest.status, finalUrl: retest.finalUrl },
    },
    failure: null,
  };
}

/**
 * Probe an outbound link and say why it got no answer (ADR-044): a failure
 * that is not a timeout, refusal or TLS error is `nxdomain` when DNS says the
 * name does not exist (one DNS question per probe).
 */
export async function probeLink(
  ctx: CollectorContext,
  fetcher: SafeFetch,
  pace: Pace,
  url: string,
  userAgent?: string,
): Promise<{ probe: LinkProbe; failure: ProbeFailure | null }> {
  const result = await probeOnce(ctx, { fetcher, pace, url }, userAgent);
  if (
    result.failure === "other" &&
    (await dnsNameMissing(new URL(url).hostname))
  )
    return { probe: null, failure: "nxdomain" };
  return result;
}

/** Probe `url`; `userAgent` undefined = the fetcher's default (Handbook) UA. */
export async function probeUrl(
  ctx: CollectorContext,
  fetcher: SafeFetch,
  pace: Pace,
  url: string,
  userAgent?: string,
): Promise<LinkProbe> {
  return (await probeOnce(ctx, { fetcher, pace, url }, userAgent)).probe;
}

/** Status a browser ends up with: the browser retest when there was one. */
export function effectiveStatus(p: LinkProbe): number | null {
  if (!p) return null;
  return p.browserRetest ? p.browserRetest.status : p.status;
}

/** Run `task` over `items` with `workers` in parallel, results in order. */
export async function pool<T, R>(
  items: readonly T[],
  workers: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = Array.from({ length: items.length });
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await task(items[i]);
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  return out;
}

/**
 * `pool` inside one time-limited unit: past `ctx.deadline` no new item starts.
 * A site that answers 429 slows the pacer to 4 s per request; without a limit
 * its few hundred probes outlasted the 30-min step and failed the run.
 */
export async function poolInTime<T, R>(
  ctx: Pick<CollectorContext, "deadline">,
  items: readonly T[],
  workers: number,
  task: (item: T) => Promise<R>,
): Promise<{ done: R[]; unchecked?: number }> {
  const out = await pool(items, workers, async (item) =>
    pastDeadline(ctx) ? null : { value: await task(item) },
  );
  const done = out.flatMap((o) => (o ? [o.value] : []));
  const unchecked = items.length - done.length;
  return { done, ...(unchecked > 0 ? { unchecked } : {}) };
}
