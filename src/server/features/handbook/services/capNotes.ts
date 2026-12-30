// Page-cap and scope notes for the runs list and run page (B13 WO-B13-014,
// E27; B18 WO-B18-015).
// Handbook reads pages on its own and stops at its own limit; the notes
// quote that one limit (WO-B29-001: the list and the run page give the same
// text, both from the run's stored coverage).
import { parseAuditConfig } from "@/server/lib/audit/types";
import { gapLines } from "@/server/features/handbook/engine/coverage-gaps";
import { scopeLines } from "@/server/features/handbook/engine/depth";
import type {
  CoverageGap,
  CrawlScope,
} from "@/server/features/handbook/contracts/exports";

type CapRun = { coverageCapped: boolean; coverageRead: number | null };
type CapAudit = { pagesCrawled: number; config: string } | null;

const SHORT_NAME_NOTE =
  "This site refuses the app's full crawler name; pages were read with the short name OpenSEO-Handbook/1.0.";

export function capNotes(
  run: CapRun,
  audit: CapAudit,
  /** The run's stored coverage (`coverage_extra`, ADR-040). */
  coverage?: {
    shortName?: true;
    scope?: CrawlScope;
    unrendered?: ReadonlyArray<{ url: string; reason: string }>;
    resourcesCap?: { found: number; checked: number };
    gaps?: readonly CoverageGap[];
  },
): string[] {
  const read = run.coverageRead ?? 0;
  const notes: string[] = [];
  // WO-B27-001: one info line, no severity, no score effect.
  if (coverage?.shortName) notes.push(SHORT_NAME_NOTE);
  // WO-B27-090: pages read but not rendered, by reason, with the URLs.
  if (coverage?.unrendered?.length)
    notes.push(unrenderedNote(coverage.unrendered));
  // WO-B31-012 (ADR-045): SUPP-20 has no item row, so its cap is noted here.
  const cap = coverage?.resourcesCap;
  if (cap)
    notes.push(
      `Broken-file check (images, CSS, scripts) stopped at its cap: ${cap.checked} of ${cap.found} resource URLs checked, most-used first; the other ${cap.found - cap.checked} were not checked.`,
    );
  notes.push(...gapLines(coverage?.gaps));
  // WO-B27-003 / 004: runs that stored their scope quote its one limit.
  if (coverage?.scope)
    return [
      ...notes,
      ...scopeLines(coverage.scope, { read, capped: run.coverageCapped }),
    ];
  // Runs before ADR-040 stored no scope: one Handbook line (WO-B29-001 drops
  // the separate site-audit limit line: one limit per run).
  if (run.coverageCapped) {
    notes.push(
      `Handbook stopped at its page or time limit: ${read} pages read; results are incomplete.`,
    );
  }
  const config = audit ? parseAuditConfig(audit.config) : null;
  // Scope the user chose on Check a site (B18 WO-B18-015).
  if (config?.excludePaths?.length) {
    notes.push(`Sections left out: ${config.excludePaths.join(", ")}.`);
  }
  return notes;
}

const UNRENDERED_URLS_SHOWN = 10;

function unrenderedNote(
  unrendered: ReadonlyArray<{ url: string; reason: string }>,
): string {
  const byReason = new Map<string, number>();
  for (const u of unrendered)
    byReason.set(u.reason, (byReason.get(u.reason) ?? 0) + 1);
  const reasons = [...byReason].map(([r, n]) => `${r} ${n}`).join(", ");
  const shown = unrendered.slice(0, UNRENDERED_URLS_SHOWN).map((u) => u.url);
  const more = unrendered.length - shown.length;
  return `Not rendered in a browser: ${unrendered.length} ${unrendered.length === 1 ? "page" : "pages"} (${reasons}); checks that need the rendered page skip them: ${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}.`;
}
