import type {
  CollectedData,
  Coverage,
} from "@/server/features/handbook/contracts/collectors";
import type { CoverageGap } from "@/server/features/handbook/contracts/exports";
import { coverageGaps } from "@/server/features/handbook/engine/coverage-gaps";

/**
 * Page coverage plus the live pages the render did not read (WO-B27-090,
 * ADR-041) and the SUPP-20 resource cap when it was hit (WO-B31-012,
 * ADR-045) and what the run could not check (ADR-046). A leaf module: no database or env import.
 */
export function runCoverage(
  collected: Partial<CollectedData>,
  /** What the AI step could not read (ADR-046). */
  ai: readonly CoverageGap[] = [],
): Coverage | null {
  const pages = collected.pages;
  if (pages?.status !== "ok" || !pages.coverage) return null;
  const render = collected.render;
  const unrendered = render?.status === "ok" ? render.unrendered : undefined;
  const resources = collected.resources;
  const resourcesCap =
    resources?.status === "ok" &&
    resources.found > resources.resources.length + (resources.unchecked ?? 0)
      ? { found: resources.found, checked: resources.resources.length }
      : undefined;
  const gaps = coverageGaps(collected, ai);
  return {
    ...pages.coverage,
    ...(unrendered?.length ? { unrendered } : {}),
    ...(resourcesCap ? { resourcesCap } : {}),
    ...(gaps.length > 0 ? { gaps } : {}),
  };
}
