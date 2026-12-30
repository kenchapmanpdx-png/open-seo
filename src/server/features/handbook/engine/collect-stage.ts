import type {
  CollectedData,
  Collector,
  CollectorContext,
  CollectorKey,
} from "@/server/features/handbook/contracts/collectors";

/** Units of a staged run, in order (`engine/stages.ts`). */
export const STAGES = [
  "crawl",
  "render",
  "axe",
  "lighthouse",
  "map",
  "reduce",
  "checks",
  "report",
] as const;
export type StageName = (typeof STAGES)[number];

/** Collector keys owned by a sidecar stage; every other collector runs in `crawl`. */
export const STAGE_COLLECTORS: Partial<
  Record<StageName, readonly CollectorKey[]>
> = {
  render: ["render"],
  // WO-B28-004: one cheap `/tls` call, no browser slot; rides the axe unit.
  axe: ["axe", "certificate"],
  lighthouse: ["lighthouse"],
};

function collectorStage(key: CollectorKey): StageName {
  return STAGES.find((s) => STAGE_COLLECTORS[s]?.includes(key)) ?? "crawl";
}

/**
 * Crawl batch 1 (B18 WO-B18-011): the link, outbound and resource probes run
 * in their own unit after the page crawl, so neither half can reach the
 * 30-min step timeout on a large site. The bot comparison is batch 2 for the
 * same reason. Every other crawl collector is batch 0.
 */
const CRAWL_PROBE_KEYS: readonly CollectorKey[] = [
  "outbound",
  "linkTargets",
  "resources",
];

function collectorBatch(key: CollectorKey): number {
  if (key === "botFetch") return 2;
  return CRAWL_PROBE_KEYS.includes(key) ? 1 : 0;
}

/**
 * Runs the collectors `stage` owns (in dependency order) on top of `prior`
 * and returns only their output. A throwing collector reads `unavailable`.
 */
export async function collectStage(
  collectors: readonly Collector<CollectorKey>[],
  ctx: CollectorContext,
  stage: StageName,
  prior: Partial<CollectedData>,
  batch = 0,
): Promise<Partial<CollectedData>> {
  const collected: Partial<CollectedData> = { ...prior };
  const produced: Partial<CollectedData> = {};
  const run = async (collector: Collector<CollectorKey>) => {
    let value: unknown;
    try {
      value = await collector.collect(ctx, collected);
    } catch (error) {
      ctx.log("handbook.collector.error", {
        key: collector.key,
        error: String(error),
      });
      value = {
        status: "unavailable",
        reason: `collector error: ${String(error).slice(0, 200)}`,
      };
    }
    Object.assign(collected, { [collector.key]: value });
    Object.assign(produced, { [collector.key]: value });
  };
  const due = collectors.filter(
    (c) =>
      collectorStage(c.key) === stage &&
      (stage !== "crawl" || collectorBatch(c.key) === batch),
  );
  // Outbound links go to other sites, so they are checked while the site's
  // own links and files are: no host gets more than its usual pace.
  const beside = due.filter((c) => c.key === "outbound");
  const inOrder = async (list: readonly Collector<CollectorKey>[]) => {
    for (const collector of list) await run(collector);
  };
  await Promise.all([
    inOrder(beside),
    inOrder(due.filter((c) => c.key !== "outbound")),
  ]);
  return produced;
}
