import type {
  CollectedData,
  CollectorContext,
} from "@/server/features/handbook/contracts/collectors";
import type { LighthouseData } from "@/server/features/handbook/contracts/render-data";
import { normalizeUrl } from "@/server/features/handbook/checks/support";
import {
  lighthouseEscalations,
  lighthouseMobileBase,
} from "@/server/features/handbook/engine/escalations";
import {
  perUrl,
  UNIT_TIME_LIMIT,
  withMissed,
  type Missed,
  type Outcome,
} from "./sidecar-per-url";

type LighthousePage = LighthouseData["pages"][number];
type FormFactor = LighthousePage["formFactor"];

type Measured = Awaited<ReturnType<typeof perUrl<LighthousePage>>>;
const pagesOf = (r: Measured) => (r.status === "ok" ? r.pages : []);

/**
 * What is left for this part of the speed test; null = nothing. The first
 * part has no `prior`. The second one gets the pages the first had no time
 * for; a page that failed for another reason is not tried again.
 */
function partPlan(
  prior: CollectedData["lighthouse"] | undefined,
  home: string,
) {
  if (!prior)
    return {
      before: [] as LighthousePage[],
      missed: [] as Missed,
      tried: new Set<string>(),
      desktop: true,
    };
  if (prior.status !== "ok") return null;
  const all = prior.missed ?? [];
  const late = all.filter((m) => m.reason === UNIT_TIME_LIMIT);
  if (late.length === 0) return null;
  const missed = all.filter((m) => m.reason !== UNIT_TIME_LIMIT);
  const mobile = prior.pages.filter((p) => p.formFactor === "mobile");
  return {
    before: [...prior.pages],
    missed,
    tried: new Set([...mobile, ...missed].map((p) => normalizeUrl(p.url))),
    desktop:
      !prior.pages.some((p) => p.formFactor === "desktop") &&
      late.some((m) => normalizeUrl(m.url) === normalizeUrl(home)),
  };
}

/**
 * `full` (HANDBOOK_LIGHTHOUSE=templates): rank-1 of every template (cap 15)
 * + 3 heaviest pages on mobile, home on desktop, then the LCP > 4 s and
 * > 5 MB escalations (FULL-READ §4) on mobile. Two units (B33 WO-003): on a
 * slow site the second one measures what the first one's 20 minutes left
 * over; otherwise it hands the first one's pages on at once.
 */
export async function lighthouseTemplates(
  ctx: CollectorContext,
  collected: Partial<CollectedData>,
  run: (form: FormFactor) => (url: string) => Promise<Outcome<LighthousePage>>,
): Promise<CollectedData["lighthouse"]> {
  const prior = collected.lighthouse;
  const home = new URL("/", ctx.origin).href;
  const plan = partPlan(prior, home);
  if (!plan)
    return prior ?? { status: "unavailable", reason: "no pages rendered" };
  const { before, missed, tried } = plan;
  const measure = (urls: string[] | null, form: FormFactor) =>
    perUrl(ctx, "lighthouse", urls, run(form), (url, reason) =>
      missed.push({ url, reason }),
    );
  const untried = (urls: string[]) =>
    urls.filter((u) => {
      if (tried.has(normalizeUrl(u))) return false;
      tried.add(normalizeUrl(u));
      return true;
    });

  const baseUrls =
    collected.templates?.status === "ok"
      ? lighthouseMobileBase(collected)
      : null;
  const base = await measure(baseUrls && untried(baseUrls), "mobile");
  const desktop = plan.desktop ? await measure([home], "desktop") : null;
  const inBase = new Set((baseUrls ?? []).map(normalizeUrl));
  const { slow, heavy } = lighthouseEscalations(collected, [
    ...before.filter((p) => inBase.has(normalizeUrl(p.url))),
    ...pagesOf(base),
  ]);
  const more = untried([...slow, ...heavy].flatMap((f) => f.urls));
  const escalated = more.length > 0 ? await measure(more, "mobile") : null;

  const pages = [
    ...before,
    ...[base, desktop, escalated].flatMap((r) => (r ? pagesOf(r) : [])),
  ];
  if (pages.length > 0)
    return withMissed(
      {
        status: "ok",
        ...(prior?.status === "ok" && prior.field
          ? { field: prior.field }
          : {}),
        pages,
      },
      missed,
    );
  return base.status === "ok" || !desktop ? base : desktop;
}
