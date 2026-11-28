import type { CollectedData } from "@/server/features/handbook/contracts/collectors";
import type { RenderData } from "@/server/features/handbook/contracts/render-data";
import { normalizeUrl } from "@/server/features/handbook/checks/support";
import { perUrl, UNIT_TIME_LIMIT, type Outcome } from "./sidecar-per-url";
import { RENDER_BATCH_SIZE } from "./sidecar-targets";

type RenderPage = RenderData["pages"][number];
type Unrendered = { url: string; reason: string };

/**
 * One render stage batch (WO-B27-090, ADR-041): the next RENDER_BATCH_SIZE
 * of `all` not tried by an earlier batch. Pages the time limit stopped are
 * tried again by the next batch; a page that failed keeps its reason. The
 * result re-emits the earlier batches' pages (stage outputs merge
 * last-wins) and lists every page of `all` not rendered, with the reason.
 */
export async function renderBatch(
  ctx: Parameters<typeof perUrl>[0],
  collected: Partial<CollectedData>,
  all: readonly string[] | null,
  renderPage: (url: string) => Promise<Outcome<RenderPage>>,
): Promise<CollectedData["render"]> {
  const prior = collected.render?.status === "ok" ? collected.render : null;
  const failed = (prior?.unrendered ?? []).filter(
    (u) => u.reason !== UNIT_TIME_LIMIT,
  );
  const tried = new Set(
    [...(prior?.pages ?? []), ...failed].map((p) => normalizeUrl(p.url)),
  );
  const urls = all
    ?.filter((u) => !tried.has(normalizeUrl(u)))
    .slice(0, RENDER_BATCH_SIZE);
  if (prior && !urls?.length) return prior;
  const failedNow: Unrendered[] = [];
  const result = await perUrl(
    ctx,
    "render",
    urls ?? null,
    renderPage,
    (url, reason) => failedNow.push({ url, reason }),
  );
  const pages = [
    ...(prior?.pages ?? []),
    ...(result.status === "ok" ? result.pages : []),
  ];
  if (pages.length === 0) return result;
  const stopped = [
    ...failed,
    ...failedNow.filter((f) => f.reason !== UNIT_TIME_LIMIT),
  ];
  const done = new Set([...pages, ...stopped].map((p) => normalizeUrl(p.url)));
  const unrendered = [
    ...stopped,
    ...(all ?? [])
      .filter((u) => !done.has(normalizeUrl(u)))
      .map((url) => ({ url, reason: UNIT_TIME_LIMIT })),
  ];
  return {
    status: "ok",
    pages,
    ...(unrendered.length > 0 ? { unrendered } : {}),
  };
}
