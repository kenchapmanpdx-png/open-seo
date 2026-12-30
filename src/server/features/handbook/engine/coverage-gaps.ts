import { sort } from "remeda";
import type { CollectedData } from "@/server/features/handbook/contracts/collectors";
import type { CoverageGap } from "@/server/features/handbook/contracts/exports";

/**
 * What a run set out to check and could not, with the reason (ADR-046). A step
 * that failed or ran out of time no longer costs the report, so the report has
 * to say what is missing: a silent gap reads like a pass.
 */
const URLS_KEPT = 20;
/** `completeCollected`'s reason for a collector the run never had (CLI without the browser helper). */
export const NOT_CONFIGURED = "collector not configured";

type Missed = ReadonlyArray<{ url: string; reason: string }>;

/** One gap per reason, most pages first. */
export function missedGaps(
  what: CoverageGap["what"],
  missed: Missed,
): CoverageGap[] {
  const groups = new Map<string, Set<string>>();
  for (const { url, reason } of missed)
    groups.set(reason, (groups.get(reason) ?? new Set<string>()).add(url));
  return sort(
    [...groups].map(([reason, urls]) => ({
      what,
      reason,
      count: urls.size,
      urls: [...urls].slice(0, URLS_KEPT),
    })),
    (a, b) => b.count - a.count,
  );
}

const TIME_LIMIT = "time limit";

/** A whole browser step without a result (count 0); not a run without the helper. */
const notRun = (
  what: CoverageGap["what"],
  data: { status: string; reason?: string } | undefined,
): CoverageGap[] =>
  data?.status === "unavailable" && data.reason !== NOT_CONFIGURED
    ? [{ what, reason: data.reason ?? "unavailable", count: 0 }]
    : [];

export function coverageGaps(
  collected: Partial<CollectedData>,
  /** Pages the AI did not read, or why its step did not run (map stage). */
  ai: readonly CoverageGap[] = [],
): CoverageGap[] {
  const {
    render,
    axe,
    lighthouse,
    botFetch,
    outbound,
    linkTargets,
    resources,
  } = collected;
  const unchecked = (what: CoverageGap["what"], count: number | undefined) =>
    count ? [{ what, reason: TIME_LIMIT, count }] : [];
  const browser = notRun("browser", render);
  // Named once: the browser helper being down stops all three steps, and pages
  // it could not open are already listed as not rendered.
  const other = (gaps: CoverageGap[]) =>
    gaps.filter((g) => g.reason !== browser[0]?.reason);
  const unrendered = new Set(
    (render?.status === "ok" ? (render.unrendered ?? []) : []).map(
      (u) => u.url,
    ),
  );
  return [
    ...browser,
    ...other(notRun("accessibility", axe)),
    ...other(notRun("speed", lighthouse)),
    ...(axe?.status === "ok"
      ? missedGaps(
          "accessibility",
          (axe.missed ?? []).filter((m) => !unrendered.has(m.url)),
        )
      : []),
    ...(lighthouse?.status === "ok"
      ? missedGaps("speed", [
          ...(lighthouse.missed ?? []),
          ...lighthouse.pages
            .filter((p) => p.lcpMs === null || p.cls === null)
            .map((p) => ({ url: p.url, reason: "no reading" })),
        ])
      : []),
    ...ai,
    ...(botFetch?.status === "ok"
      ? unchecked(
          "bots",
          botFetch.timeLimit &&
            botFetch.timeLimit.planned - botFetch.timeLimit.made,
        )
      : []),
    ...(linkTargets?.status === "ok"
      ? unchecked("ownLinks", linkTargets.unchecked)
      : []),
    ...(outbound?.status === "ok"
      ? unchecked("outsideLinks", outbound.unchecked)
      : []),
    ...(resources?.status === "ok"
      ? unchecked("files", resources.unchecked)
      : []),
  ];
}

const pages = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

const TEXT: Record<CoverageGap["what"], (count: number) => string> = {
  browser: () => "The checks that open pages in a browser did not run",
  accessibility: (n) =>
    n
      ? `Accessibility not checked on ${pages(n)}`
      : "Accessibility not checked",
  speed: (n) =>
    n ? `Speed not measured on ${pages(n)}` : "Speed not measured",
  ai: (n) => `AI did not read ${pages(n)}`,
  aiStep: () =>
    "AI page reading did not run, so the AI copy checks judged a sample of pages",
  bots: (n) => `Bot comparison stopped early: ${n} requests not made`,
  ownLinks: (n) => `${n} of the site's own links not checked`,
  outsideLinks: (n) => `${n} outside links not checked`,
  files: (n) => `${n} images, stylesheets and scripts not checked`,
};

/** One plain line per gap: run page, runs list and exports share it. */
export const gapLines = (gaps: readonly CoverageGap[] | undefined): string[] =>
  (gaps ?? []).map((g) => {
    const urls = g.urls ?? [];
    const more = g.count - urls.length;
    const list = urls.length
      ? `: ${urls.join(", ")}${more > 0 ? ` and ${more} more` : ""}`
      : "";
    return `${TEXT[g.what](g.count)} (${g.reason})${list}.`;
  });
