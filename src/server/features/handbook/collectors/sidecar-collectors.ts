import type {
  CollectedData,
  Collector,
  CollectorContext,
} from "@/server/features/handbook/contracts/collectors";
import type {
  LighthouseData,
  RenderData,
} from "@/server/features/handbook/contracts/render-data";
import {
  lighthouseResponseSchema,
  renderResponseSchema,
  type RenderRequest,
} from "@/server/features/handbook/contracts/sidecar";
import { extractHtmlFacts } from "@/server/features/handbook/engine/html-facts";
import { numericMismatches } from "@/server/features/handbook/engine/numeric-parity";
import { renderRemovedAiTexts } from "@/server/features/handbook/engine/ai-addressed";
import { normalizeUrl } from "@/server/features/handbook/checks/support";
import {
  lighthouseEscalations,
  lighthouseMobileBase,
} from "@/server/features/handbook/engine/escalations";
import { createLimiter } from "./limiter";
import {
  LIGHTHOUSE_BATCH_SIZE,
  livePageUrls,
  sampleUrls,
  screenshotTargets,
} from "./sidecar-targets";
import {
  createRenderThrottle,
  perUrl,
  withMissed,
  type Missed,
  type Outcome,
} from "./sidecar-per-url";
import { renderBatch } from "./sidecar-render-batch";
import { createSidecarCall, type SidecarConfig } from "./sidecar-call";
import { createCertificateCollector } from "./certificate";

export type { SidecarConfig };
import { renderOnlyLinks } from "./site-crawl";
import {
  encode,
  pageWeight,
  renderBlocking,
  uncompressed,
  effectPicker,
  robotsBlockedEffect,
  withRestartRetry,
} from "./sidecar-effects";
import { createAxeCollector } from "./sidecar-axe";
import { axePage, jsOffNeeded, jsOffView } from "./sidecar-page-facts";

/**
 * K3 client collectors (ADR-004): `render`, `axe` and `lighthouse` call the
 * local render sidecar. `quick`: one sample URL per template (rank 1, max
 * 16). `full` (FULL-READ §2/§3.3): `render` covers every 200 HTML page,
 * scrolled to the end, first-screen screenshots only for template rank-1,
 * home, contact and hub pages. Axe: samples (`full`: every live page).
 * Lighthouse, one at a time: `quick` home + first 2 samples, mobile; `full`
 * rank-1 per template (cap 15) + 3 heaviest pages mobile, home desktop, plus
 * the LCP / page-weight escalations (`engine/escalations.ts`). Every sidecar call goes through one limiter
 * (`concurrency`, default 3 = the sidecar's default MAX_RENDERS, ADR-018);
 * beacons are always recorded then aborted (ADR-021). The sidecar is
 * operator config (never a site URL), so it is called with plain fetch, not
 * the site-scoped SSRF fetch. Per-URL failures are logged and skipped; when
 * every URL fails the collector is unavailable with the first reason.
 */
/** A known non-2xx status (null = sidecar saw no main response). */
const non2xx = (status: number | null) =>
  status !== null && (status < 200 || status >= 300);

type LighthousePage = LighthouseData["pages"][number];

export function createSidecarCollectors(config: SidecarConfig) {
  const full = config.depth === "full";
  const { sidecar, startUnit } = createSidecarCall(config);
  // Lighthouse cannot run two audits at once in one sidecar process.
  const oneAtATime = createLimiter(1);
  // `all`: URLs already tried by an earlier batch of this process, so a
  // failing page is not retried by every later batch.
  const lighthouseTried = new Set<string>();

  const render: Collector<"render"> = {
    key: "render",
    dependsOn: full ? ["templates", "pages"] : ["templates"],
    collect: async (ctx, collected) => {
      startUnit(ctx.deadline);
      const samples = sampleUrls(collected);
      const all = full && samples ? livePageUrls(collected) : samples;
      // WO-B27-090: earlier render batches' pages (effects already counted).
      const prior = collected.render?.status === "ok" ? collected.render : null;
      const effects = effectPicker(collected, all ?? [], prior?.pages);
      const firstSamples = new Set(
        (sampleUrls(collected, Infinity) ?? []).map(normalizeUrl),
      );
      const shots = full
        ? screenshotTargets(all ?? [], samples ?? [])
        : new Set((samples ?? []).map(normalizeUrl));
      // Non-2xx renders are skipped: they hold no page to read.
      const retryThrottled = createRenderThrottle((retryInMs) =>
        ctx.log("handbook.sidecar.throttled", { retryInMs }),
      );
      // WO-B19-016 retry for renders too: a sidecar restart mid-run (stall
      // guard) otherwise drops every render in flight, effect renders included.
      const renderCall = (body: RenderRequest) =>
        withRestartRetry(
          () => sidecar("/render", body, renderResponseSchema),
          config.url,
          () => ctx.log("handbook.sidecar.render_retry", { url: body.url }),
        );
      return renderBatch(ctx, collected, all, renderPage);

      async function renderPage(
        url: string,
      ): Promise<Outcome<RenderData["pages"][number]>> {
        const base = {
          url,
          viewport: "mobile",
          scrollToEnd: full,
          blockBeacons: true,
        } as const;
        const raw =
          collected.pages?.status === "ok"
            ? collected.pages.snapshots.find((s) => s.url === url)
            : undefined;
        const js = await retryThrottled(
          () =>
            renderCall({
              ...base,
              javascript: true,
              // axe reads lazy sections too: only on a page scrolled to its end.
              axe: full,
              screenshot: shots.has(normalizeUrl(url)) ? "firstScreen" : "none",
            }),
          (r) => r.ok && r.value.status === 429,
        );
        if (!js.ok) return js;
        if (non2xx(js.value.status))
          return { ok: false, reason: `render HTTP ${js.value.status}` };
        const jsFacts = extractHtmlFacts(js.value.html, js.value.finalUrl);
        // JS-off view: opened in the browser only where a check quotes it; on
        // every other page the server HTML already is that view.
        const jsOff = jsOffNeeded(
          raw,
          js.value,
          jsFacts,
          firstSamples.has(normalizeUrl(url)),
        )
          ? await retryThrottled(
              () =>
                renderCall({
                  ...base,
                  scrollToEnd: false,
                  javascript: false,
                  screenshot: "none",
                }),
              (r) => r.ok && r.value.status === 429,
            )
          : null;
        const noJs = jsOff?.ok && !non2xx(jsOff.value.status) ? jsOff : null;
        // A failed JS-off view never costs the page its real render.
        if (jsOff && !noJs) {
          const reason = jsOff.ok
            ? `render HTTP ${js.value.status} (no-JS ${jsOff.value.status})`
            : jsOff.reason;
          if (!raw) return { ok: false, reason };
          ctx.log("handbook.render.js_off_failed", { url, reason });
        }
        const [renderedKey, nojsKey, firstScreenKey] = await Promise.all([
          ctx.storeBody("rendered", url, encode(js.value.html), "text/html"),
          noJs
            ? ctx.storeBody("nojs", url, encode(noJs.value.html), "text/html")
            : (raw?.rawKey ?? ""),
          js.value.screenshotPng
            ? ctx.storeBody(
                "screenshot",
                url,
                Uint8Array.from(Buffer.from(js.value.screenshotPng, "base64")),
                "image/png",
              )
            : null,
        ]);
        // WO-B19-004 effect: re-render without robots-blocked requests.
        const without = {
          ...base,
          javascript: true,
          screenshot: "none",
        } as const;
        const robotsBlocked = await robotsBlockedEffect(
          (abortUrls) => renderCall({ ...without, abortUrls }),
          js.value,
          jsFacts.markup.text,
          effects.pick(url, js.value.requests) ? collected.robots : undefined,
          (reason) =>
            ctx.log("handbook.render.robots_effect_failed", { url, reason }),
        );
        effects.measured(robotsBlocked?.urls ?? []);
        const page: RenderData["pages"][number] = {
          url,
          js: {
            finalUrl: js.value.finalUrl,
            status: js.value.status,
            renderedKey,
            words: jsFacts.words,
            requests: js.value.requests,
            pageWeightBytes: pageWeight(js.value.requests),
            mediaElements: js.value.mediaElements,
            opacityZeroWords: js.value.opacityZeroWords,
            mainWords: js.value.mainWords,
            robotsBlocked,
            firstScreenActions: js.value.firstScreenActions,
            forms: jsFacts.markup.counts.forms,
            // Without the raw snapshot every rendered link would look JS-only.
            ...(raw
              ? {
                  renderOnlyLinks: renderOnlyLinks(
                    url,
                    jsFacts.links,
                    raw.links,
                  ),
                  numericMismatches: numericMismatches(
                    raw.markup.text,
                    jsFacts.markup.text,
                  ),
                  aiAddressedRemoved: renderRemovedAiTexts(
                    raw.aiAddressed,
                    jsFacts.markup.text,
                  ),
                }
              : {}),
          },
          noJs: jsOffView(noJs?.value ?? null, raw, nojsKey),
          firstScreenKey,
          consoleErrors: js.value.consoleErrors,
          ...(js.value.axe ? { axe: axePage(url, js.value.axe) } : {}),
        };
        return { ok: true, value: page };
      }
    },
  };

  /** One Lighthouse run (sequential across the whole collector). */
  const lighthouseRun =
    (ctx: CollectorContext, formFactor: "mobile" | "desktop") =>
    async (url: string): Promise<Outcome<LighthousePage>> => {
      const res = await withRestartRetry(
        () =>
          oneAtATime(() =>
            sidecar(
              "/lighthouse",
              { url, formFactor },
              lighthouseResponseSchema,
            ),
          ),
        config.url,
        () => ctx.log("handbook.sidecar.lighthouse_retry", { url }),
      );
      if (!res.ok) return res;
      const storageKey = await ctx.storeBody(
        "lighthouse",
        url,
        encode(JSON.stringify(res.value.report)),
        "application/json",
      );
      return {
        ok: true,
        value: {
          url,
          formFactor,
          environment: res.value.environment,
          performance: res.value.categories.performance,
          lcpMs: res.value.metrics.lcpMs,
          cls: res.value.metrics.cls,
          tbtMs: res.value.metrics.tbtMs,
          lcpElement: res.value.lcpElement,
          storageKey,
          renderBlocking: renderBlocking(res.value.report),
          uncompressed: uncompressed(res.value.report),
        },
      };
    };

  const lighthouse: Collector<"lighthouse"> = {
    key: "lighthouse",
    dependsOn: full ? ["templates", "render"] : ["templates"],
    async collect(ctx, collected) {
      startUnit(ctx.deadline);
      const home = new URL("/", ctx.origin).href;
      const mobile = lighthouseRun(ctx, "mobile");
      const missed: Missed = [];
      const onFail = (url: string, reason: string) =>
        missed.push({ url, reason });
      if (!full) {
        const samples = sampleUrls(collected);
        const urls = samples
          ? [home, ...samples.filter((u) => u !== home)].slice(0, 3)
          : null;
        return withMissed(
          await perUrl(ctx, "lighthouse", urls, mobile, onFail),
          missed,
        );
      }
      if (config.lighthouse === "all")
        return lighthouseAllBatch(ctx, collected);
      // `full` (HANDBOOK_LIGHTHOUSE=templates): rank-1 of every template
      // (cap 15) + 3 heaviest pages on mobile, home on desktop, then the
      // LCP > 4 s and > 5 MB escalations (FULL-READ §4) on mobile.
      const baseUrls =
        collected.templates?.status === "ok"
          ? lighthouseMobileBase(collected)
          : null;
      const base = await perUrl(ctx, "lighthouse", baseUrls, mobile, onFail);
      const desktop = await perUrl(
        ctx,
        "lighthouse",
        [home],
        lighthouseRun(ctx, "desktop"),
        onFail,
      );
      const baseRuns = base.status === "ok" ? base.pages : [];
      const { slow, heavy } = lighthouseEscalations(collected, baseRuns);
      const tried = new Set((baseUrls ?? []).map(normalizeUrl));
      const more = [...slow, ...heavy]
        .flatMap((f) => f.urls)
        .filter((u) => {
          if (tried.has(normalizeUrl(u))) return false;
          tried.add(normalizeUrl(u));
          return true;
        });
      const escalated =
        more.length > 0
          ? await perUrl(ctx, "lighthouse", more, mobile, onFail)
          : ({ status: "unavailable", reason: "none" } as const);
      const pages = [base, desktop, escalated].flatMap((r) =>
        r.status === "ok" ? r.pages : [],
      );
      if (pages.length > 0) return withMissed({ status: "ok", pages }, missed);
      return base.status === "ok" ? base : desktop;
    },
  };

  /**
   * `all` (FULL-READ §2): one batch = the next 25 live pages not yet
   * measured, mobile only; the first batch also runs home on desktop. The
   * batch re-emits the earlier batches' pages, so the last batch holds them
   * all (stage outputs merge last-wins).
   */
  async function lighthouseAllBatch(
    ctx: CollectorContext,
    collected: Partial<CollectedData>,
  ): Promise<CollectedData["lighthouse"]> {
    const prior =
      collected.lighthouse?.status === "ok" ? collected.lighthouse.pages : [];
    const done = new Set([
      ...lighthouseTried,
      ...prior
        .filter((p) => p.formFactor === "mobile")
        .map((p) => normalizeUrl(p.url)),
    ]);
    const live = livePageUrls(collected);
    const next = live
      ?.filter((u) => !done.has(normalizeUrl(u)))
      .slice(0, LIGHTHOUSE_BATCH_SIZE);
    for (const u of next ?? []) lighthouseTried.add(normalizeUrl(u));
    const mobile = await perUrl(
      ctx,
      "lighthouse",
      next ?? null,
      lighthouseRun(ctx, "mobile"),
    );
    const desktop =
      collected.lighthouse === undefined
        ? await perUrl(
            ctx,
            "lighthouse",
            [new URL("/", ctx.origin).href],
            lighthouseRun(ctx, "desktop"),
          )
        : null;
    const pages = [
      ...prior,
      ...[mobile, desktop].flatMap((r) => (r?.status === "ok" ? r.pages : [])),
    ];
    if (pages.length > 0) return { status: "ok", pages };
    return collected.lighthouse ?? mobile;
  }

  return [
    render,
    createAxeCollector({ full, sidecar, startUnit }),
    lighthouse,
    createCertificateCollector(sidecar),
  ] as const;
}
