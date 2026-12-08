import { sort } from "remeda";
import { buildCsv } from "@/client/lib/csv";
import type {
  HandbookCategory,
  ReportJson,
} from "@/server/features/handbook/contracts/exports";
import {
  provisionalRenderNote,
  siteRefusedStatus,
} from "@/server/features/handbook/contracts/grade-view";
import { SEVERITY_LABELS } from "./labels";

/**
 * Fix List (B14 WO-B14-003, fork/NOVICE-UI.md §2): a run's findings as a
 * to-do list. Pure helpers; `FixList.tsx` renders them.
 */
export type Finding = ReportJson["findings"][number];
export type CategoryFilter = "all" | HandbookCategory;

const FIX_GROUPS = [
  { key: "must", severities: ["S1"] },
  { key: "should", severities: ["S2"] },
  { key: "nice", severities: ["S3", "S4"] },
] as const;

/**
 * WO-B31-003: AI-judged findings sit in their own section after Nice to have;
 * Must / Should / Nice hold black-and-white findings only. Grade unchanged
 * (LLM findings never cap, ADR-019). Revert phrase "AI findings back in the
 * fix list".
 */
const AI_GROUP = {
  key: "ai",
  label: "AI review (judgment, not pass / fail)",
  help: "An AI model judged these from the page text. They are opinions to look at, not rule failures, and do not change the grade.",
} as const;

const isAi = (f: Finding) => f.source === "llm";

/** Scored findings plus the unscored additional ones (both are fixes). */
export function fixFindings(report: ReportJson): Finding[] {
  return [...report.findings, ...(report.additionalFindings ?? [])];
}

/**
 * Findings by priority group, then the AI review section. Within a group:
 * open rows first, then most pages first; done rows sink.
 */
export function buildFixGroups(
  findings: Finding[],
  filter: CategoryFilter,
  done: ReadonlySet<string>,
) {
  const visible = findings.filter(
    (f) => filter === "all" || (f.categories ?? []).includes(filter),
  );
  const ordered = (list: Finding[]) =>
    sort(
      list,
      (a, b) =>
        Number(done.has(a.code)) - Number(done.has(b.code)) ||
        b.urls.length - a.urls.length,
    );
  // WO-B22-001, WO-B31-002: findings with no stated search or AI effect fold
  // into a collapsed "Housekeeping" section at every severity (revert phrase
  // "hygiene can be Should"); grade and CSV are unchanged.
  const folds = (f: Finding) => f.effect === "hygiene";
  const group = (
    key: string,
    label: string,
    help: string,
    members: Finding[],
  ) => {
    const sorted = ordered(members);
    return {
      key,
      label,
      help,
      /** One per finding: the CSV and the counts behind the grade. */
      findings: sorted,
      /** What the list shows: same-title findings as one row (WO-B16-004). */
      rows: mergeSameTitle(
        sorted.filter((f) => !folds(f)),
        done,
      ),
      /** Folded rows, shown collapsed under the group. */
      housekeeping: mergeSameTitle(sorted.filter(folds), done),
    };
  };
  return [
    ...FIX_GROUPS.map((g) =>
      group(
        g.key,
        SEVERITY_LABELS[g.severities[0]].label,
        SEVERITY_LABELS[g.severities[0]].help,
        visible.filter(
          (f) =>
            !isAi(f) &&
            (g.severities as readonly string[]).includes(f.severity),
        ),
      ),
    ),
    group(AI_GROUP.key, AI_GROUP.label, AI_GROUP.help, visible.filter(isAi)),
  ];
}

/**
 * Same-title findings in one priority group shown as one row (B16 WO-B16-004,
 * ADR-030 §6): display only, every finding stays a sub-row with its own done
 * state. A row is done when all its findings are; done rows sink.
 */
export type FixRow = { title: string; findings: Finding[]; done: boolean };

function mergeSameTitle(
  findings: Finding[],
  done: ReadonlySet<string>,
): FixRow[] {
  const byTitle = new Map<string, Finding[]>();
  for (const f of findings) {
    const members = byTitle.get(f.title);
    if (members) members.push(f);
    else byTitle.set(f.title, [f]);
  }
  const rows = [...byTitle].map(([title, members]) => ({
    title,
    findings: members,
    done: members.every((f) => done.has(f.code)),
  }));
  return sort(rows, (a, b) => Number(a.done) - Number(b.done));
}

const TOP_FIXES = 5;

/**
 * Dashboard card (WO-B14-006): first open Must, then Should rows, ≤ 5.
 * Deterministic, non-hygiene rows only (WO-B31-002, WO-B31-003).
 */
export function topFixes(findings: Finding[], done: ReadonlySet<string>) {
  const [must, should] = buildFixGroups(findings, "all", done);
  return [...must.rows, ...should.rows]
    .filter((row) => !row.done)
    .slice(0, TOP_FIXES);
}

/** Checklist items the app could not check, with their reason. */
export function blockedItems(report: Pick<ReportJson, "items">) {
  return report.items.filter((i) => i.status === "BLOCKED");
}

/**
 * Why a check could not run, in plain words (B16 WO-B16-002, ADR-030 §7).
 * First matching note wins; the table is mirrored in fork/RUNBOOK.md
 * § "Couldn't check". `expected` causes need no action.
 */
const BLOCKED_CAUSES = [
  {
    // WO-B19-016: the browser helper ran, its speed test did not.
    key: "speed",
    match: /^lighthouse unavailable/i,
    label: "Speed checks did not run",
    action:
      "The browser helper's speed test failed during this check. Check again.",
    expected: false,
  },
  {
    key: "browser",
    match: /render unavailable|^(render|axe|lighthouse) unavailable|sidecar/i,
    label: "Needs the browser helper",
    action: "Start it, then Check again.",
    expected: false,
  },
  {
    key: "ai-budget",
    match: /^llm (budget|credits)|requires more credits/i,
    label: "The AI review ran out of budget or credits",
    action: "Add credits or raise the AI budget, then Check again.",
    expected: false,
  },
  {
    key: "ai-off",
    match: /^no llm key|LLM map stage/i,
    label: "Needs the AI review",
    action: "Optional. Add an AI key in the settings to run these.",
    expected: true,
  },
  {
    key: "ai-unsure",
    match: /^llm unsure/i,
    label: "The AI reviewer was not sure",
    action: "Look at these yourself; Details says why.",
    expected: true,
  },
  {
    key: "crux",
    match: /CRUX_API_KEY|CrUX API/,
    label: "Needs a free Google key (CrUX)",
    action: "Optional. Real-visitor speed data needs it.",
    expected: true,
  },
  {
    key: "search-data",
    match: /serp pages unavailable|dataforseo credit/i,
    label: "Needs search-results data",
    action: "Add DataForSEO credit, then Check again.",
    expected: false,
  },
  {
    key: "owner-fact",
    match: /^gate ".*" = \?/,
    label: "Needs a fact only you know",
    action: "Expected. Details shows the question; check it yourself.",
    expected: true,
  },
  {
    key: "owner-decision",
    match: /^Owner to record/,
    label: "Needs your decision",
    action:
      "Expected. Decide which AI bots may read the site; Details lists them.",
    expected: true,
  },
  {
    key: "off",
    match: /^operator: /,
    label: "Turned off in this app",
    action: "Expected.",
    expected: true,
  },
  {
    key: "pages",
    match: /pages unavailable|stats on fewer than two pages/i,
    label: "Not enough pages were read",
    action: "Check again; if it repeats, the site blocked the reader.",
    expected: false,
  },
  {
    key: "check-failed",
    match: /^check (error|contract violation)/,
    label: "The check itself failed",
    action: "Check again; if it repeats, report it as a bug.",
    expected: false,
  },
] as const;

/**
 * WO-B24-001: the site refused the helper's render (4xx, helper healthy). Every
 * "render unavailable" note of that run shares the cause; a re-check cannot fix
 * it. Mirrored in fork/RUNBOOK.md § "Couldn't check".
 */
const SITE_REFUSED_CAUSE = {
  key: "site-refused",
  label: "The site refused the browser helper",
  action:
    "Expected for this site. Its server blocks automated browsers; these checks cannot run here. Check again will not change this.",
  expected: true,
};

const OTHER_CAUSE = {
  key: "other",
  label: "Could not be checked (other)",
  action: "Details shows the reason.",
  expected: false,
};

type BlockedItem = ReturnType<typeof blockedItems>[number];
type BlockedCause = {
  key: string;
  label: string;
  action: string;
  expected: boolean;
  items: BlockedItem[];
};

/** Blocked items grouped by cause, in table order; never drops an item. */
export function blockedCauses(
  report: Pick<ReportJson, "items">,
): BlockedCause[] {
  const groups = new Map<string, BlockedCause>();
  const refused = siteRefusedStatus(report.items) !== null;
  for (const item of blockedItems(report)) {
    const found = BLOCKED_CAUSES.find((c) => c.match.test(item.note ?? ""));
    const cause =
      refused && /render unavailable/.test(item.note ?? "")
        ? SITE_REFUSED_CAUSE
        : found
          ? {
              key: found.key,
              label: found.label,
              action: found.action,
              expected: found.expected,
            }
          : OTHER_CAUSE;
    const group = groups.get(cause.key) ?? { ...cause, items: [] };
    group.items.push(item);
    groups.set(cause.key, group);
  }
  const order = [
    SITE_REFUSED_CAUSE.key,
    ...BLOCKED_CAUSES.map((c) => c.key),
    OTHER_CAUSE.key,
  ];
  return sort(
    [...groups.values()],
    (a, b) => order.indexOf(a.key) - order.indexOf(b.key),
  );
}

/** "21 checks" / "1 check". */
export const checksCount = (n: number) => (n === 1 ? "1 check" : `${n} checks`);

const CSV_URL_LIMIT = 50;

/** CSV in priority order: one row per finding, up to 50 URLs per row. */
export function fixListCsv(findings: Finding[]): string {
  const rows = buildFixGroups(findings, "all", new Set()).flatMap((group) =>
    group.findings.map((f) => [
      group.label,
      (f.categories ?? []).join(" "),
      f.effect ?? "",
      f.source,
      f.title,
      f.fix,
      f.urls.length,
      f.urls.slice(0, CSV_URL_LIMIT).join(" "),
    ]),
  );
  return buildCsv(
    [
      "priority",
      "categories",
      "effect",
      "source",
      "title",
      "how_to_fix",
      "pages_count",
      "pages",
    ],
    rows,
  );
}

/** `window.localStorage` itself throws in some sandboxed frames. */
export function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Done checkboxes live in the browser only; storage failures are ignored. */
const doneKey = (runId: string) => `fork:fix-done:${runId}`;
type DoneStorage = Pick<Storage, "getItem" | "setItem">;

export function loadDone(runId: string, storage: DoneStorage): Set<string> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(doneKey(runId)) ?? "[]");
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((c): c is string => typeof c === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

export function saveDone(
  runId: string,
  done: ReadonlySet<string>,
  storage: DoneStorage,
) {
  try {
    storage.setItem(doneKey(runId), JSON.stringify([...done]));
  } catch {
    // No persistence (private mode, quota): the checkbox still toggles.
  }
}

/**
 * Why the grade is provisional, or null: the runner notes "render
 * unavailable: <reason>" on BLOCKED items (WO-B4-006, WO-B13-007).
 */
/**
 * WO-B20-003: which open must-fix finding(s) capped the grade, by title and
 * page count ("Capped at 39 by: <title> on 2 pages"). Null when not capped.
 * The codes come from the stored cap reason ("open S1: F01, F03").
 */
export function capNote(report: {
  score: { final: number; capReason: string | null } | null;
  findings: ReadonlyArray<Pick<Finding, "code" | "title" | "urls">>;
}): string | null {
  const reason = report.score?.capReason;
  if (!reason || !report.score) return null;
  const codes = new Set(reason.replace(/^open S1:\s*/, "").split(/,\s*/));
  const causes = report.findings
    .filter((f) => codes.has(f.code))
    .map((f) => {
      const n = f.urls.length;
      return n > 0 ? `${f.title} on ${n} page${n === 1 ? "" : "s"}` : f.title;
    });
  return `Capped at ${report.score.final} by: ${causes.length > 0 ? causes.join("; ") : reason}`;
}

export function provisionalReason(
  report: Pick<ReportJson, "items">,
): string | null {
  const note = provisionalRenderNote(report);
  if (!note) return null;
  return (
    note.replace(/^render unavailable:?\s*/, "").replace(/\.$/, "") ||
    "render unavailable"
  );
}

/**
 * "This grade is not final" banner (B16 WO-B16-003, ADR-030 §8). Display
 * only: the stored reason and the export wording stay "provisional".
 */
export function notFinalNote(input: {
  reason: string | null;
  runDate: string;
  newerRunId: string | null;
}) {
  if (!input.reason) return null;
  const date = new Date(input.runDate).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  return {
    title: "This grade is not final",
    body: `Checked on ${date} without the browser helper (${helperProblem(input.reason)}), so pages that need JavaScript were not fully checked.`,
    newerRunId: input.newerRunId,
  };
}

/**
 * WO-B24-001: info note for a run whose site refused the browser helper. The
 * grade is final (a re-check cannot change it); the note names the limit.
 */
export function siteRefusalNote(report: Pick<ReportJson, "items">) {
  const status = siteRefusedStatus(report.items);
  if (status === null) return null;
  const n =
    blockedCauses(report).find((c) => c.key === SITE_REFUSED_CAUSE.key)?.items
      .length ?? 0;
  return {
    title: "Some checks cannot run on this site",
    body: `${checksCount(n)} could not run: the site blocks automated browsers (HTTP ${status}). The grade covers everything else and is final.`,
  };
}

/** The stored reason in plain words; the raw text stays under Details. */
function helperProblem(reason: string) {
  const refused = /render HTTP (4\d\d)/.exec(reason);
  if (refused) return `the site refused it (HTTP ${refused[1]})`;
  if (/not configured/i.test(reason)) return "it was not set up";
  if (/unreachable|fetch failed|no sidecar/i.test(reason))
    return "it was not running";
  return "it returned an error";
}

/** Newest completed run of the same site that started after `run`, or null. */
export function newerCompletedRun(
  runs: readonly {
    id: string;
    origin: string;
    status: string;
    startedAt: string | Date;
  }[],
  run: { id: string; origin: string; startedAt: string | Date },
): string | null {
  const after = new Date(run.startedAt).getTime();
  const newer = runs.filter(
    (r) =>
      r.id !== run.id &&
      r.origin === run.origin &&
      r.status === "completed" &&
      new Date(r.startedAt).getTime() > after,
  );
  return (
    sort(
      newer,
      (a, b) =>
        new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    )[0]?.id ?? null
  );
}
