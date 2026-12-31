import type { CollectedData } from "@/server/features/handbook/contracts/collectors";
import type { RenderData } from "@/server/features/handbook/contracts/render-data";
import type { RenderResponse } from "@/server/features/handbook/contracts/sidecar";
import { extractHtmlFacts } from "@/server/features/handbook/engine/html-facts";
import {
  sleep,
  withRetry,
} from "@/server/features/handbook/engine/transient-retry";
import {
  compareRenderedText,
  containsText,
  robotsBlockedRequests,
} from "@/server/features/handbook/engine/robots-blocked";
import { withoutSuggestions } from "@/server/features/handbook/engine/suggestion-blocks";
import { normalizeUrl } from "@/server/features/handbook/checks/support";
import { z } from "zod";
import type { Outcome } from "./sidecar-per-url";
import { effectRenderUrls } from "./sidecar-targets";

type RobotsBlocked = RenderData["pages"][number]["js"]["robotsBlocked"];

/**
 * P3-20 by effect (WO-B19-004, ADR-033): when the normal render made
 * robots-blocked same-host requests, render again with exactly those URLs
 * aborted and compare the visible text. Undefined when nothing is blocked
 * or the second render fails (the check then keeps the by-type rule).
 * A difference must hold twice (B19 run 91): a control render with nothing
 * aborted keeps only sentences present in both normal renders (a review
 * carousel, a typing animation vary on their own), and a second render with
 * the requests aborted keeps only sentences missing both times (a slow
 * third-party widget can fail to load once under load).
 * A difference is then read again without the suggestion blocks ("You may
 * also like"): when the page's own text is the same, `onlySuggestions` is set
 * (B33 WO-001).
 */
/** Effect renders beyond the template samples (B20 run 93). */
const MAX_EXTRA_EFFECTS = 20;

/**
 * Which rendered pages get the robots-blocked effect re-render: the
 * template samples (`effectRenderUrls`), plus any page whose blocked requests were
 * not measured yet, up to MAX_EXTRA_EFFECTS pages. A template's first sample
 * may load no blocked request while its other pages do (BadGEO
 * /icon-only.html vs /needs-blocked-js.html, B20 run 93).
 */
export function effectPicker(
  collected: Partial<CollectedData>,
  rendered: string[],
  /** Pages an earlier render batch kept (WO-B27-090): their effects count. */
  prior: RenderData["pages"] = [],
) {
  const effectSet = effectRenderUrls(collected, rendered);
  const measured = new Set(
    prior.flatMap((p) => p.js.robotsBlocked?.urls ?? []),
  );
  let extra = prior.filter(
    (p) => p.js.robotsBlocked && !effectSet.has(normalizeUrl(p.url)),
  ).length;
  return {
    pick(url: string, requests: RenderResponse["requests"]): boolean {
      const robots = collected.robots;
      if (robots?.status !== "ok") return false;
      if (effectSet.has(normalizeUrl(url))) return true;
      if (extra >= MAX_EXTRA_EFFECTS) return false;
      const fresh = robotsBlockedRequests(requests, robots).blocked.some(
        (b) => !measured.has(b.url),
      );
      if (fresh) extra += 1;
      return fresh;
    },
    measured(urls: readonly string[]) {
      for (const u of urls) measured.add(u);
    },
  };
}

export async function robotsBlockedEffect(
  renderWithout: (abortUrls: string[]) => Promise<Outcome<RenderResponse>>,
  normal: RenderResponse,
  normalText: string,
  robots: CollectedData["robots"] | undefined,
  onFail: (reason: string) => void = () => {},
): Promise<RobotsBlocked> {
  if (robots?.status !== "ok") return undefined;
  const urls = [
    ...new Set(
      robotsBlockedRequests(normal.requests, robots).blocked.map((b) => b.url),
    ),
  ];
  if (urls.length === 0) return undefined;
  const htmlOf = async (abortUrls: string[]) => {
    const r = await renderWithout(abortUrls);
    if (!r.ok) return onFail(r.reason);
    const status = r.value.status;
    if (status !== null && (status < 200 || status >= 300))
      return onFail(`HTTP ${status}`);
    return { html: r.value.html, finalUrl: r.value.finalUrl };
  };
  const blocked = await htmlOf(urls.slice(0, 200));
  if (!blocked) return undefined;
  // Opened only when the text differs, and then once for both comparisons.
  const control = once(() => htmlOf([]));
  const again = once(() => htmlOf(urls.slice(0, 200)));

  /** The comparison on one reading of the page: all its text, or its own text. */
  const compare = async (before: string, read: (p: Opened) => string) => {
    const first = compareRenderedText(before, read(blocked));
    if (first.sameContent) return first;
    const controlPage = await control();
    if (!controlPage) return first;
    const controlText = read(controlPage);
    const stable = first.missing.filter((s) => containsText(controlText, s));
    if (stable.length === 0)
      return { ...first, sameContent: true, missing: [] };
    const againPage = await again();
    if (!againPage) return { ...first, missing: stable };
    const againText = read(againPage);
    const repeated = stable.filter((s) => !containsText(againText, s));
    return { ...first, sameContent: repeated.length === 0, missing: repeated };
  };

  const all = await compare(normalText, visibleText);
  const result = { urls, ...all, missing: lines(all.missing) };
  if (all.sameContent) return result;
  const own = withoutSuggestions(normal.html);
  if (own.words === 0) return result;
  const ownText = await compare(
    visibleText({ html: own.html, finalUrl: normal.finalUrl }),
    (p) => visibleText({ ...p, html: withoutSuggestions(p.html).html }),
  );
  return ownText.sameContent
    ? { ...result, onlySuggestions: true }
    : { ...result, missing: lines(ownText.missing) };
}

const lines = (missing: string[]) =>
  missing.slice(0, 5).map((s) => s.slice(0, 200));

type Opened = { html: string; finalUrl: string };
const visibleText = (p: Opened) =>
  extractHtmlFacts(p.html, p.finalUrl).markup.text;

function once<T>(run: () => Promise<T>): () => Promise<T> {
  let started: Promise<T> | null = null;
  return () => (started ??= run());
}

/** Polls the sidecar `/health` every 5 s until it answers ok or `ms` passes. */
async function waitHealthy(url: string, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    await sleep(5_000);
    try {
      const res = await fetch(`${url.replace(/\/$/, "")}/health`, {
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) return true;
    } catch {
      // still restarting
    }
  }
  return false;
}

/**
 * WO-B19-016: a dropped connection (the sidecar process restarted, e.g. its
 * stall guard after axe deadline misses) gets one retry once `/health`
 * answers again (≤ 90 s).
 */
export async function withRestartRetry<T>(
  attempt: () => Promise<Outcome<T>>,
  sidecarUrl: string,
  onRetry: () => void,
): Promise<Outcome<T>> {
  return withRetry(attempt, {
    tries: 2,
    // "has been closed": the browser crashed under this page; it is running again.
    retryable: (o) =>
      !o.ok && /unreachable|has been closed|Target closed/.test(o.reason),
    wait: () => {
      onRetry();
      return waitHealthy(sidecarUrl, 90_000);
    },
  });
}

/** Σ transferBytes, unknown sizes (aborted, opaque) skipped. */
export function pageWeight(
  requests: ReadonlyArray<{ transferBytes?: number | null }>,
): number {
  return requests.reduce((sum, r) => sum + (r.transferBytes ?? 0), 0);
}

export const encode = (text: string) => new TextEncoder().encode(text);

/** Visible text of an axe node's outer HTML, ≤120 chars (P8-02, contracts 1.3.0). */
export const nodeText = (html: string) =>
  extractHtmlFacts(html, "https://axe.invalid/").markup.text.slice(0, 120);

// Lighthouse `render-blocking-resources` audit details (P7-05, contracts 1.3.0).
const renderBlockingSchema = z.object({
  audits: z.object({
    "render-blocking-resources": z.object({
      details: z.object({
        items: z.array(
          z.object({ url: z.string(), wastedMs: z.number().nonnegative() }),
        ),
      }),
    }),
  }),
});

/** Undefined when the report lacks the audit (older Lighthouse or no items). */
export function renderBlocking(report: unknown) {
  const parsed = renderBlockingSchema.safeParse(report);
  return parsed.success
    ? parsed.data.audits["render-blocking-resources"].details.items.map(
        (item) => ({ url: item.url, wastedMs: Math.round(item.wastedMs) }),
      )
    : undefined;
}

// Lighthouse `uses-text-compression` audit details (SUPP-30, WO-B28-002 #13).
const compressionSchema = z.object({
  audits: z.object({
    "uses-text-compression": z.object({
      details: z.object({
        items: z.array(
          z.object({
            url: z.string(),
            totalBytes: z.number().nonnegative(),
            wastedBytes: z.number().nonnegative(),
          }),
        ),
      }),
    }),
  }),
});

/** Text files served without compression; undefined when the report lacks the audit. */
export function uncompressed(report: unknown) {
  const parsed = compressionSchema.safeParse(report);
  return parsed.success
    ? parsed.data.audits["uses-text-compression"].details.items.map((i) => ({
        url: i.url,
        totalBytes: Math.round(i.totalBytes),
        wastedBytes: Math.round(i.wastedBytes),
      }))
    : undefined;
}
