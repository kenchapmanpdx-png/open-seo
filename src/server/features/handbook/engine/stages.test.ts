import { describe, expect, it, vi } from "vitest";
import type {
  CollectedData,
  Collector,
  CollectorContext,
  CollectorKey,
} from "@/server/features/handbook/contracts/collectors";
import { snapshot } from "@/server/features/handbook/checks/check-test-fixtures";
import { createMemoryEvidenceStore } from "./memory-evidence-store";
import {
  collectStage,
  createEvidenceStageStore,
  createMemoryStageTracker,
  loadCollected,
  planBatches,
  runStagedHandbook,
  runStageUnit,
  skipUnit,
  STEP_FAILED,
  type StageContext,
  type StageEngine,
} from "./stages";

const robots = {
  status: "unavailable",
  reason: "fixture",
} satisfies CollectedData["robots"];

function engine(): StageEngine & { seen: Partial<CollectedData>[] } {
  const seen: Partial<CollectedData>[] = [];
  return {
    seen,
    collect: vi.fn(async (stage) => (stage === "crawl" ? { robots } : {})),
    evaluate: vi.fn(async (collected: Partial<CollectedData>) => {
      seen.push(collected);
    }),
    report: vi.fn(async () => {}),
  };
}

function context(overrides: Partial<StageContext> = {}): StageContext {
  return {
    tracker: createMemoryStageTracker(),
    store: createEvidenceStageStore(createMemoryEvidenceStore(), "p", "r"),
    startedAt: new Date("2026-11-18T00:00:00Z"),
    maxMinutes: 90,
    now: () => new Date("2026-11-18T00:10:00Z"),
    ...overrides,
  };
}

const pagesOf = (n: number) => ({ status: "ok", snapshots: Array(n) });

describe("staged run", () => {
  it("crawl runs as two units: pages first, then the probes on the stored pages", async () => {
    const ran: string[] = [];
    const fake = (key: CollectorKey): Collector<CollectorKey> => ({
      key,
      dependsOn: [],
      collect: async (_ctx, collected) => {
        ran.push(key);
        return key === "robots"
          ? robots
          : {
              status: "unavailable",
              reason: collected.robots ? "saw robots" : "no robots",
            };
      },
    });
    const collectors = [fake("robots"), fake("outbound")];
    const collectorCtx: CollectorContext = {
      runId: "r",
      origin: "https://example.com",
      fetch: () => Promise.reject(new Error("unused")),
      fetchOffsite: () => Promise.reject(new Error("unused")),
      storeBody: async (kind, url) => `${kind}:${url}`,
      log: () => {},
    };
    const tracker = createMemoryStageTracker();
    const run = engine();
    vi.mocked(run.collect).mockImplementation((stage, prior, batch) =>
      collectStage(collectors, collectorCtx, stage, prior, batch),
    );
    await runStagedHandbook(run, context({ tracker }));
    expect(ran).toEqual(["robots", "outbound"]);
    expect(tracker.rows.get("crawl:0")?.status).toBe("done");
    expect(tracker.rows.get("crawl:1")?.status).toBe("done");
    expect(run.seen[0]?.outbound).toEqual({
      status: "unavailable",
      reason: "saw robots",
    });
  });

  it("checks outbound links beside the site's own links and files; the bot comparison is its own unit", async () => {
    const order: string[] = [];
    const slow = new Set<CollectorKey>(["outbound"]);
    const fake = (key: CollectorKey): Collector<CollectorKey> => ({
      key,
      dependsOn: [],
      collect: async () => {
        order.push(`${key} starts`);
        await new Promise((r) => setTimeout(r, slow.has(key) ? 30 : 1));
        order.push(`${key} ends`);
        return robots;
      },
    });
    const collectors = (
      ["outbound", "linkTargets", "resources", "botFetch"] as const
    ).map(fake);
    const ctx: CollectorContext = {
      runId: "r",
      origin: "https://example.com",
      fetch: () => Promise.reject(new Error("unused")),
      fetchOffsite: () => Promise.reject(new Error("unused")),
      storeBody: async () => "k",
      log: () => {},
    };
    const out = await collectStage(collectors, ctx, "crawl", {}, 1);
    expect(new Set(Object.keys(out))).toEqual(
      new Set(["linkTargets", "outbound", "resources"]),
    );
    expect(order.at(-1)).toBe("outbound ends");
    expect(order.indexOf("resources starts")).toBeGreaterThan(
      order.indexOf("linkTargets ends"),
    );
    expect(
      Object.keys(await collectStage(collectors, ctx, "crawl", {}, 2)),
    ).toEqual(["botFetch"]);
  });

  it("keeps what an earlier render batch measured when later ones were skipped or failed, and loads no more than that", async () => {
    const saved: Record<string, unknown> = {
      "crawl:0": { robots, pages: pagesOf(1) },
      "render:0": { render: { status: "ok", pages: ["old"] } },
      "render:1": { render: { status: "ok", pages: [] }, pages: pagesOf(3) },
      "render:2": { render: { status: "unavailable", reason: "no storage" } },
      "render:3": {},
    };
    const loads: string[] = [];
    const store = {
      save: async () => {},
      load: async (stage: string, batch: number) => {
        loads.push(`${stage}:${batch}`);
        return saved[`${stage}:${batch}`] ?? null;
      },
    };
    const out = await loadCollected(store, { ...planBatches({}), render: 4 });
    expect(out.robots).toEqual(robots);
    expect(out.render).toEqual({ status: "ok", pages: [] });
    expect(out.pages).toEqual(pagesOf(3));
    expect(loads.filter((l) => l.startsWith("render"))).toEqual([
      "render:3",
      "render:2",
      "render:1",
    ]);
  });

  it("a try that ends after its retry or its skip writes nothing", async () => {
    const ctx = context();
    const batches = planBatches({});
    const release: Array<() => void> = [];
    const run = engine();
    vi.mocked(run.collect).mockImplementation(async (_stage, _prior) => {
      const nth = release.length;
      await new Promise<void>((resolve) => release.push(resolve));
      return { robots: { status: "unavailable", reason: `try ${nth + 1}` } };
    });
    const unit = () => runStageUnit("render", 0, batches, run, ctx);
    const waitFor = (n: number) =>
      vi.waitFor(() => expect(release).toHaveLength(n));
    const first = unit();
    await waitFor(1);
    const second = unit();
    await waitFor(2);
    release[1]();
    expect(await second).toBe("done");
    release[0]();
    expect(await first).toBe("replayed");
    expect(await ctx.store.load("render", 0)).toMatchObject({
      robots: { reason: "try 2" },
    });

    const late = runStageUnit("map", 0, batches, run, ctx);
    await waitFor(3);
    await skipUnit("map", 0, ctx, STEP_FAILED);
    release[2]();
    expect(await late).toBe("replayed");
    expect(await ctx.store.load("map", 0)).toEqual({
      aiGaps: [{ what: "aiStep", reason: STEP_FAILED, count: 0 }],
    });
  });

  it("replaying finished stages is a no-op and checks reload stored facts", async () => {
    const ctx = context();
    const first = engine();
    await runStagedHandbook(first, ctx);
    expect(first.seen[0]?.robots).toEqual(robots);
    const replay = engine();
    await runStagedHandbook(replay, ctx);
    expect(replay.collect).not.toHaveBeenCalled();
    expect(replay.evaluate).not.toHaveBeenCalled();
    expect(replay.report).not.toHaveBeenCalled();
  });

  it("retries a failed unit with attempt + 1", async () => {
    const tracker = createMemoryStageTracker();
    const ctx = context({ tracker });
    const flaky = engine();
    vi.mocked(flaky.collect).mockRejectedValueOnce(new Error("sidecar 502"));
    const batches = planBatches({});
    await expect(
      runStageUnit("render", 0, batches, flaky, ctx),
    ).rejects.toThrow("sidecar 502");
    expect(tracker.rows.get("render:0")).toMatchObject({
      status: "failed",
      attempt: 1,
    });
    await runStageUnit("render", 0, batches, flaky, ctx);
    expect(tracker.rows.get("render:0")).toMatchObject({
      status: "done",
      attempt: 2,
    });
  });

  it("past the run cap skips the remaining collection stages and still reports", async () => {
    const tracker = createMemoryStageTracker();
    const late = engine();
    await runStagedHandbook(
      late,
      context({ tracker, now: () => new Date("2026-11-18T02:00:00Z") }),
    );
    expect(tracker.rows.get("render:0")?.status).toBe("skipped");
    expect(tracker.rows.get("map:0")?.status).toBe("skipped");
    expect(tracker.rows.get("checks:0")?.status).toBe("done");
    expect(late.report).toHaveBeenCalled();
    expect(late.seen[0]?.render).toEqual({
      status: "unavailable",
      reason: "run time cap",
    });
  });

  it("Lighthouse all: 60 live pages → 3 batches and the cap rises 0.6 min per page", async () => {
    const pages = {
      status: "ok",
      snapshots: Array.from({ length: 60 }, (_, i) => snapshot(`/p${i}`)),
    } satisfies CollectedData["pages"];
    const tracker = createMemoryStageTracker();
    const run = engine();
    vi.mocked(run.collect).mockImplementation(async (stage) =>
      stage === "crawl" ? { pages } : {},
    );
    // Minute 100: past the 90-min base cap, inside 90 + 60 × 0.6 = 126.
    await runStagedHandbook(
      run,
      context({
        tracker,
        lighthouse: "all",
        now: () => new Date("2026-11-18T01:40:00Z"),
      }),
    );
    expect(planBatches({ pages }, "all").lighthouse).toBe(3);
    expect(planBatches({ pages }).lighthouse).toBe(2);
    expect(
      [0, 1, 2].map((b) => tracker.rows.get(`lighthouse:${b}`)?.status),
    ).toEqual(["done", "done", "done"]);
  });

  it("a sidecar probe reason skips every browser unit with that reason; other stages run", async () => {
    const tracker = createMemoryStageTracker();
    const run = engine();
    const sidecarProbe = vi.fn(async () => "sidecar unreachable: ECONNREFUSED");
    await runStagedHandbook(run, context({ tracker, sidecarProbe }));
    for (const stage of ["render", "axe", "lighthouse"])
      expect(tracker.rows.get(`${stage}:0`)).toMatchObject({
        status: "skipped",
        error: "sidecar unreachable: ECONNREFUSED",
      });
    for (const stage of ["crawl", "map", "checks"])
      expect(tracker.rows.get(`${stage}:0`)?.status).toBe("done");
    expect(sidecarProbe).toHaveBeenCalledTimes(1);
    expect(run.seen[0]?.render).toEqual({
      status: "unavailable",
      reason: "sidecar unreachable: ECONNREFUSED",
    });
  });

  it("a render step that failed twice does not switch off the later browser units", async () => {
    const ctx = context({ sidecarProbe: async () => null });
    const batches = planBatches({});
    await skipUnit("render", 0, ctx, `${STEP_FAILED}: timed out`);
    expect(await runStageUnit("axe", 0, batches, engine(), ctx)).toBe("done");
    expect(await runStageUnit("lighthouse", 0, batches, engine(), ctx)).toBe(
      "done",
    );
  });

  it("a usable sidecar at render batch 0 runs every browser unit and probes once", async () => {
    const tracker = createMemoryStageTracker();
    const sidecarProbe = vi.fn(async () => null);
    await runStagedHandbook(engine(), context({ tracker, sidecarProbe }));
    for (const stage of ["render", "axe", "lighthouse"])
      expect(tracker.rows.get(`${stage}:0`)?.status).toBe("done");
    expect(sidecarProbe).toHaveBeenCalledTimes(1);
  });
});
