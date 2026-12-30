import { queryOptions } from "@tanstack/react-query";
import {
  getForkHealth,
  getHandbookRun,
  getHandbookRunProgress,
  getHandbookSettings,
  listHandbookEvidence,
  listHandbookRuns,
} from "@/server/features/handbook/functions";

/** TanStack Query options around the handbook server functions (ADR-010). */
export const handbookSettingsQuery = (projectId: string) =>
  queryOptions({
    queryKey: ["handbook", projectId, "settings"],
    queryFn: () => getHandbookSettings({ data: { projectId } }),
  });

export const handbookRunsQuery = (projectId: string) =>
  queryOptions({
    queryKey: ["handbook", projectId, "runs"],
    queryFn: () =>
      listHandbookRuns({ data: { projectId }, signal: pollSignal() }),
    // Runs change while a workflow writes them; do not show a stale list.
    staleTime: 0,
  });

const POLL_MS = 5_000;
/**
 * Every poll of a live run. A poll with no answer is dropped after 15 s and
 * asked again: without a limit one lost answer froze the numbers until a
 * reload. Polls go on while the tab is in the background.
 */
export const pollSignal = (ms = 15_000) => AbortSignal.timeout(ms);
/** The full report of a large site is a heavier answer than a progress line. */
const REPORT_MS = 60_000;
export const LIVE_POLL = { refetchIntervalInBackground: true } as const;
const isLive = (status: string) => status === "queued" || status === "running";
/** Not known yet (the first answers failed): keep asking, less often. */
const UNKNOWN_POLL_MS = 15_000;

/** Next poll of a status: while it is live or unknown, never once it is final. */
export const pollWhile = (
  status: string | undefined,
  live: (status: string) => boolean = isLive,
) => (status === undefined ? UNKNOWN_POLL_MS : live(status) ? POLL_MS : false);

export const handbookRunQuery = (projectId: string, runId: string) =>
  queryOptions({
    queryKey: ["handbook", projectId, "runs", runId],
    queryFn: () =>
      getHandbookRun({
        data: { projectId, runId },
        signal: pollSignal(REPORT_MS),
      }),
    ...LIVE_POLL,
    // Picks up the final report once a live run finishes.
    refetchInterval: ({ state: { data } }) =>
      data === null ? false : pollWhile(data?.run.status),
  });

/** Live progress of a queued or running run; polling stops at a final status. */
export const handbookRunProgressQuery = (projectId: string, runId: string) =>
  queryOptions({
    queryKey: ["handbook", projectId, "runs", runId, "progress"],
    queryFn: () =>
      getHandbookRunProgress({
        data: { projectId, runId },
        signal: pollSignal(),
      }),
    ...LIVE_POLL,
    refetchInterval: ({ state: { data } }) =>
      data === null ? POLL_MS : pollWhile(data?.status),
  });

export const handbookEvidenceQuery = (projectId: string, runId: string) =>
  queryOptions({
    queryKey: ["handbook", projectId, "runs", runId, "evidence"],
    queryFn: () => listHandbookEvidence({ data: { projectId, runId } }),
  });

/** Fork status (WO-B13-011); null in hosted mode. Polled once a minute. */
export const forkHealthQuery = () =>
  queryOptions({
    queryKey: ["fork-health"],
    queryFn: () => getForkHealth(),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
