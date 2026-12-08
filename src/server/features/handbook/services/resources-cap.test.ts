import { describe, expect, it } from "vitest";
import type { CollectedData } from "@/server/features/handbook/contracts/collectors";
import { capNotes } from "./capNotes";
import { runCoverage } from "./runCoverage";

/**
 * WO-B31-012 (ADR-045): SUPP-20 has no item-status row (ADR-020), so the
 * "N resource URLs checked (cap 300)" scope was never stored
 * (nwpersonaltraining.com). The cap now rides on the run's coverage.
 */
const collected = (found: number, checked: number): Partial<CollectedData> => ({
  pages: {
    status: "ok",
    snapshots: [],
    coverage: { discovered: 1, read: 1, capped: false },
  },
  resources: {
    status: "ok",
    found,
    resources: Array.from({ length: checked }, (_, i) => ({
      url: `https://a.test/${i}.js`,
      kind: "js" as const,
      sourceUrls: [],
      probe: { status: 200 } as never,
    })),
  },
});

describe("SUPP-20 resource cap note (WO-B31-012)", () => {
  it("is stored with the coverage and shown on the run page when the cap was hit", () => {
    const coverage = runCoverage(collected(412, 300));
    expect(coverage?.resourcesCap).toEqual({ found: 412, checked: 300 });
    expect(
      capNotes(
        { coverageCapped: false, coverageRead: 1 },
        null,
        coverage ?? {},
      ),
    ).toEqual([
      "Broken-file check (images, CSS, scripts) stopped at its cap: 300 of 412 resource URLs checked, most-used first; the other 112 were not checked.",
    ]);
  });

  it("is absent when every resource URL was checked", () => {
    expect(runCoverage(collected(40, 40))?.resourcesCap).toBeUndefined();
  });
});
