import type {
  CollectedData,
  Collector,
  CollectorContext,
  CollectorKey,
} from "@/server/features/handbook/contracts/collectors";
import { withCruxField } from "../collectors/crux";
import { withMediaSizes } from "../collectors/media-sizes";
import { pastDeadline } from "../collectors/limiter";
import { UNIT_MAX_MS } from "../collectors/sidecar-call";
import { crawlSecondPass } from "../collectors/site-crawl";
import { handbookExcluded } from "./exclude";
import type { RunInput } from "./runner";
import { collectStage, type StageName } from "./stages";

/**
 * One stage's collectors. After `render`, links found only in the rendered
 * DOM get a second crawl pass and those pages are rendered too (ADR-021);
 * the stage then also re-emits `pages` and `jsonld`, which override the
 * crawl stage's output when stages merge in order. Media sizes (HEAD) are
 * added last; CrUX field data is added to the Lighthouse stage.
 */
export async function collectRunStage(
  input: RunInput,
  runCtx: CollectorContext,
  stage: StageName,
  prior: Partial<CollectedData>,
  batch = 0,
): Promise<Partial<CollectedData>> {
  // One time budget for everything the unit does, however many passes it takes.
  const ctx = { ...runCtx, deadline: Date.now() + UNIT_MAX_MS };
  const produced = await collectStage(
    input.collectors,
    ctx,
    stage,
    prior,
    batch,
  );
  // CrUX field data rides on the Lighthouse output (FULL-READ §3.10).
  if (stage === "lighthouse" && produced.lighthouse?.status === "ok")
    return {
      ...produced,
      lighthouse: {
        status: "ok",
        ...(await withCruxField(ctx, prior, produced.lighthouse)),
      },
    };
  if (stage !== "render") return produced;
  // Pages found only in the browser can lead to more of them, and one pass
  // renders at most one batch: repeat until nothing new was rendered.
  const out: Partial<CollectedData> = { ...produced };
  for (;;) {
    const before = renderedPages(out);
    Object.assign(
      out,
      await renderDiscoveredPass(input, ctx, { ...prior, ...out }),
    );
    if (renderedPages(out) === before || pastDeadline(ctx)) break;
  }
  // Media sizes once every rendered page is in (HEAD only, FULL-READ §3.12).
  if (out.render?.status === "ok")
    out.render = {
      status: "ok",
      ...(await withMediaSizes(
        ctx,
        out.render,
        out.pages?.status === "ok"
          ? out.pages.snapshots
          : prior.pages?.status === "ok"
            ? prior.pages.snapshots
            : [],
        // A later batch still renders pages: their own images are sized then.
        prior.render?.status === "ok" ? (prior.render.mediaSizes ?? []) : [],
      )),
    };
  return out;
}

const renderedPages = (data: Partial<CollectedData>) =>
  data.render?.status === "ok" ? data.render.pages.length : 0;

const isRenderCollector = (
  c: Collector<CollectorKey>,
): c is Collector<"render"> => c.key === "render";

async function renderDiscoveredPass(
  input: RunInput,
  ctx: CollectorContext,
  collected: Partial<CollectedData>,
): Promise<Partial<CollectedData>> {
  const { render, pages, jsonld } = collected;
  if (render?.status !== "ok" || pages?.status !== "ok") return {};
  const links = render.pages
    .flatMap((p) => p.js.renderOnlyLinks ?? [])
    .filter((link) => !handbookExcluded(input.excludePaths ?? [], link));
  if (links.length === 0) return {};
  const pass = await crawlSecondPass(ctx, collected, links, input.maxPages);
  ctx.log("handbook.crawl.render_pass", {
    links: new Set(links).size,
    read: pass.snapshots.length,
  });
  const out: Partial<CollectedData> = {
    pages: {
      ...pages,
      snapshots: [...pages.snapshots, ...pass.snapshots],
      coverage: pass.coverage,
    },
  };
  if (jsonld?.status === "ok")
    out.jsonld = { ...jsonld, pages: [...jsonld.pages, ...pass.jsonld] };
  const renderer = input.collectors.find(isRenderCollector);
  const found = [...pages.snapshots, ...pass.snapshots].filter(
    (s) => s.discoveredBy === "render",
  );
  const rendered = new Set(render.pages.map((p) => p.url));
  if (renderer && found.some((s) => !rendered.has(s.url))) {
    // Empty templates: `full` renders every new live page; `quick` (template
    // samples only) reads "no template samples" and renders nothing more.
    const more = await renderer.collect(ctx, {
      ...collected,
      pages: { status: "ok", snapshots: found },
      templates: { status: "ok", templates: [] },
    });
    // `more` re-emits the pages rendered before it (renderBatch), so the list
    // is merged by URL; appending it doubled every page on each batch that
    // found a new one.
    if (more.status === "ok") {
      const byUrl = new Map(
        [...render.pages, ...more.pages].map((p) => [p.url, p]),
      );
      const left = [...(render.unrendered ?? []), ...(more.unrendered ?? [])];
      const unrendered = [...new Map(left.map((u) => [u.url, u])).values()];
      const open = unrendered.filter((u) => !byUrl.has(u.url));
      const { unrendered: _before, ...rest } = render;
      out.render = {
        ...rest,
        pages: [...byUrl.values()],
        ...(open.length > 0 ? { unrendered: open } : {}),
      };
    }
  }
  return out;
}
