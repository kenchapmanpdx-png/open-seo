import { describe, expect, it } from "vitest";
import type { CollectedData } from "@/server/features/handbook/contracts/collectors";
import { depthLines } from "@/server/features/handbook/engine/depth";
import { capNotes } from "./capNotes";
import { runCoverage } from "./runCoverage";
import { runSummarySchema } from "./runSummary";

// ADR-046: a step that failed or ran out of time no longer costs the report,
// so the report says what is missing.
const pages: Partial<CollectedData> = {
  pages: {
    status: "ok",
    snapshots: [],
    coverage: { discovered: 30, read: 30, capped: false },
  },
};
const run = (measured: Partial<CollectedData>, ai?: object[]) => {
  const coverage = runCoverage(
    { ...pages, ...measured },
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the map stage's own output shape
    ai as never,
  );
  // As the app does: checks unit → stored summary → report unit.
  const stored = runSummarySchema.parse(
    JSON.parse(JSON.stringify({ tier: "T1", coverage })),
  ).coverage;
  return capNotes({ coverageCapped: false, coverageRead: 30 }, null, {
    ...stored,
  });
};
const lighthouse = (lcpMs: number | null) => ({
  url: "https://a.test/slow",
  formFactor: "mobile" as const,
  environment: "x",
  performance: null,
  lcpMs,
  cls: 0,
  tbtMs: 0,
  lcpElement: null,
  storageKey: null,
});

const resources = (found: number, unchecked?: number) => ({
  status: "ok" as const,
  found,
  resources: [],
  unchecked,
});

describe("what a run could not check", () => {
  it("reaches the run page, page by page or as a whole step", () => {
    const missed = Array.from({ length: 22 }, (_, i) => ({
      url: `https://a.test/${i}`,
      reason: "render time limit",
    }));
    const notes = run(
      {
        axe: { status: "ok", pages: [], missed },
        lighthouse: {
          status: "ok",
          pages: [lighthouse(null), lighthouse(1200)],
          missed: [{ url: "https://a.test/x", reason: "sidecar timeout" }],
        },
        botFetch: {
          status: "ok",
          fetches: [],
          timeLimit: { planned: 2310, made: 2000 },
        },
        outbound: { status: "ok", links: [], unchecked: 12 },
      },
      [{ what: "aiStep", reason: "step failed: timeout", count: 0 }],
    );
    expect(notes).toEqual([
      expect.stringMatching(
        /^Accessibility not checked on 22 pages \(render time limit\): .*\/19 and 2 more\.$/,
      ),
      "Speed not measured on 1 page (sidecar timeout): https://a.test/x.",
      "Speed not measured on 1 page (no reading): https://a.test/slow.",
      "AI page reading did not run, so the AI copy checks judged a sample of pages (step failed: timeout).",
      "Bot comparison stopped early: 310 requests not made (time limit).",
      "12 outside links not checked (time limit).",
    ]);
  });

  it("names a browser step that failed, not one the run never had", () => {
    expect(
      run({
        render: { status: "unavailable", reason: "collector not configured" },
        axe: { status: "unavailable", reason: "step failed: timeout" },
      }),
    ).toEqual(["Accessibility not checked (step failed: timeout)."]);
    const down = { status: "unavailable" as const, reason: "helper down" };
    expect(run({ render: down, axe: down, lighthouse: down })).toEqual([
      "The checks that open pages in a browser did not run (helper down).",
    ]);
  });

  it("keeps the resource cap note through the stored summary, and tells it from a time limit", () => {
    expect(run({ resources: resources(412) })[0]).toContain(
      "stopped at its cap: 0 of 412",
    );
    expect(run({ resources: resources(40, 40) })).toEqual([
      "40 images, stylesheets and scripts not checked (time limit).",
    ]);
  });

  it("is in the exports too", () => {
    expect(
      depthLines("full", {
        discovered: 1,
        read: 1,
        capped: false,
        gaps: [{ what: "ai", reason: "AI call failed", count: 2 }],
      }),
    ).toContain("AI did not read 2 pages (AI call failed).");
  });
});
