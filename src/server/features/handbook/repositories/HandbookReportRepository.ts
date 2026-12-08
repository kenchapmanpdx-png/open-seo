import { and, desc, eq, getTableColumns, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditPages, audits } from "@/db/schema";
import {
  handbookEvidence,
  handbookFindingItems,
  handbookFindings,
  handbookFindingUrls,
  handbookPageSnapshots,
  handbookRuns,
  handbookSiteProfiles,
} from "@/db/handbook-tables";
import { HandbookRepository } from "./HandbookRepository";

/**
 * Everything a run's report.json needs (WO-B4-009), each query joined to
 * `handbook_run` on `projectId` (tenant scope). Null when the run is not in
 * the project.
 */
export async function getReportRows(projectId: string, runId: string) {
  const run = await HandbookRepository.getRun(projectId, runId);
  if (!run) return null;
  // Every query joins handbook_run, so filtering on it scopes all of them.
  const inRun = and(
    eq(handbookRuns.id, runId),
    eq(handbookRuns.projectId, projectId),
  );
  // WO-B31-006 d (WO-B13-F01): one query at a time. Parallel queries on the
  // request's single pooled client stalled past 5 s; in sequence they take < 1 s.
  const siteProfile = await db
    .select(getTableColumns(handbookSiteProfiles))
    .from(handbookSiteProfiles)
    .innerJoin(handbookRuns, eq(handbookRuns.id, handbookSiteProfiles.runId))
    .where(inRun)
    .orderBy(handbookSiteProfiles.spCode);
  const items = await HandbookRepository.listItemStatuses(projectId, runId);
  const findings = await db
    .select(getTableColumns(handbookFindings))
    .from(handbookFindings)
    .innerJoin(handbookRuns, eq(handbookRuns.id, handbookFindings.runId))
    .where(inRun)
    .orderBy(handbookFindings.code);
  const findingItems = await db
    .select(getTableColumns(handbookFindingItems))
    .from(handbookFindingItems)
    .innerJoin(
      handbookFindings,
      eq(handbookFindings.id, handbookFindingItems.findingId),
    )
    .innerJoin(handbookRuns, eq(handbookRuns.id, handbookFindings.runId))
    .where(inRun);
  const findingUrls = await db
    .select(getTableColumns(handbookFindingUrls))
    .from(handbookFindingUrls)
    .innerJoin(
      handbookFindings,
      eq(handbookFindings.id, handbookFindingUrls.findingId),
    )
    .innerJoin(handbookRuns, eq(handbookRuns.id, handbookFindings.runId))
    .where(inRun);
  const evidence = await HandbookRepository.listEvidence(
    projectId,
    runId,
    2_000,
  );
  // ACCURACY #0: the upstream crawl's pages vs the pages this run read.
  // The audit is the run's own (same project, joined through the run row).
  const crawled = run.auditId
    ? await db
        .select({
          url: auditPages.url,
          status: auditPages.statusCode,
          redirectUrl: auditPages.redirectUrl,
        })
        .from(auditPages)
        .innerJoin(handbookRuns, eq(handbookRuns.auditId, auditPages.auditId))
        .where(inRun)
    : [];
  const read = run.auditId
    ? await db
        .select({
          url: handbookPageSnapshots.url,
          finalUrl: handbookPageSnapshots.finalUrl,
        })
        .from(handbookPageSnapshots)
        .innerJoin(
          handbookRuns,
          eq(handbookRuns.id, handbookPageSnapshots.runId),
        )
        .where(inRun)
    : [];
  return {
    crawled,
    read,
    run,
    siteProfile,
    items,
    findings,
    findingItems,
    findingUrls,
    evidence,
  };
}

/** A run's evidence row for one item id (run artifacts such as copy quality). */
export async function getRunItemEvidence(
  projectId: string,
  runId: string,
  itemId: string,
) {
  const rows = await db
    .select(getTableColumns(handbookEvidence))
    .from(handbookEvidence)
    .innerJoin(handbookRuns, eq(handbookRuns.id, handbookEvidence.runId))
    .where(
      and(
        eq(handbookEvidence.runId, runId),
        eq(handbookEvidence.itemId, itemId),
        eq(handbookRuns.projectId, projectId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

/** The run's linked site audit (page count + config), scoped to the project. */
export async function getRunAudit(projectId: string, auditId: string) {
  const rows = await db
    .select({ pagesCrawled: audits.pagesCrawled, config: audits.config })
    .from(audits)
    .where(and(eq(audits.id, auditId), eq(audits.projectId, projectId)))
    .limit(1);
  return rows[0] ?? null;
}

/** Recent runs with finding counts and the linked audit (cap notes). */
export async function listRuns(projectId: string, limit = 20) {
  return db
    .select({
      ...getTableColumns(handbookRuns),
      findingsCount: sql<number>`count(${handbookFindings.id})`.mapWith(Number),
      // Linked site audit, for the cap note (WO-B13-014).
      auditPagesCrawled: audits.pagesCrawled,
      auditConfig: audits.config,
    })
    .from(handbookRuns)
    .leftJoin(handbookFindings, eq(handbookFindings.runId, handbookRuns.id))
    .leftJoin(audits, eq(audits.id, handbookRuns.auditId))
    .where(eq(handbookRuns.projectId, projectId))
    .groupBy(handbookRuns.id, audits.pagesCrawled, audits.config)
    .orderBy(desc(handbookRuns.startedAt))
    .limit(limit);
}
