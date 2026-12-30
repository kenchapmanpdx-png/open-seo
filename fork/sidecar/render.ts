import { type Browser, type Request } from "@playwright/test";
import type { z } from "zod";
import type {
  renderRequestSchema,
  RenderResponse,
} from "../../src/server/features/handbook/contracts/sidecar";
import { analyzePage, settleAnimations } from "./axe";
import { classifyRequest, VIDEO_EMBED, type AbortReason } from "./classify";
import { scrollToEnd, VIEWPORTS } from "./page";

/**
 * Playwright render engine for the sidecar: a fresh context per
 * request. Render captures status, HTML, console errors, every request
 * (bytes, protocol, aborted beacons / media — K3 1.2.0), words inside
 * opacity:0 elements (after load, before scroll), the actions intersecting
 * the first viewport and video / video-iframe layout facts.
 */
type RenderRequest = z.output<typeof renderRequestSchema>;

/**
 * Runs in the page: words under opacity:0, first-viewport actions, media elements.
 * WO-B19-006: one walker for numerator and denominator. It reads the main
 * content root (`main`, `[role=main]`, else body), skips script / style /
 * noscript / template text and anything under `display:none` or
 * `visibility:hidden`; `mainWords` counts every remaining word and
 * `opacityZeroWords` those under an `opacity:0` ancestor, so the hidden
 * count can never exceed the total.
 */
function inspectPage(embedPattern: string) {
  const root = document.querySelector("main, [role=main]") ?? document.body;
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
  // No named inner functions: the bundler wraps them in `__name`, which does
  // not exist inside the page (WO-B19-006). Ancestors are walked in a loop.
  const state = new Map<Element, "skip" | "faded" | "shown">();
  let mainWords = 0;
  let opacityZeroWords = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // Unknown ancestors from the text node up to the root (or a cached one).
    const chain: Element[] = [];
    let known: "skip" | "faded" | "shown" = "shown";
    for (let el = node.parentElement; el; el = el.parentElement) {
      const cached = state.get(el);
      if (cached) {
        known = cached;
        break;
      }
      chain.push(el);
      if (el === root) break;
    }
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      const el = chain[i];
      const style = getComputedStyle(el);
      known =
        known === "skip" ||
        SKIP.has(el.tagName) ||
        style.display === "none" ||
        style.visibility === "hidden"
          ? "skip"
          : known === "faded" || style.opacity === "0"
            ? "faded"
            : "shown";
      state.set(el, known);
    }
    if (known === "skip") continue;
    const words = (node.textContent ?? "").split(/\s+/).filter(Boolean).length;
    mainWords += words;
    if (known === "faded") opacityZeroWords += words;
  }
  const firstScreenActions = [
    ...document.querySelectorAll("a, button, [role=button]"),
  ]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.width > 0 &&
        r.height > 0 &&
        r.bottom > 0 &&
        r.right > 0 &&
        r.top < window.innerHeight &&
        r.left < window.innerWidth
      );
    })
    .map((el) => ({
      tag: el.tagName.toLowerCase(),
      text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
      href: el.getAttribute("href"),
    }));
  const embed = new RegExp(embedPattern, "i");
  const mediaElements = [...document.querySelectorAll("video, iframe")]
    .map((el) => {
      const src =
        el.getAttribute("src") ??
        el.querySelector("source")?.getAttribute("src") ??
        el.getAttribute("data-src");
      const kind: "video" | "iframe" =
        el.tagName === "VIDEO" ? "video" : "iframe";
      const r = el.getBoundingClientRect();
      const ratio = getComputedStyle(el).aspectRatio;
      return {
        kind,
        src,
        firstScreen:
          r.width > 0 &&
          r.height > 0 &&
          r.top < window.innerHeight &&
          r.bottom > 0,
        reservedSize:
          (el.hasAttribute("width") && el.hasAttribute("height")) ||
          (!!ratio && ratio !== "auto"),
      };
    })
    .filter((m) => m.kind === "video" || (!!m.src && embed.test(m.src)));
  return { opacityZeroWords, mainWords, firstScreenActions, mediaElements };
}

/** Longest axe run inside a render; past it the page is left to `/axe`. */
const AXE_WAIT_MS = 25_000;

/** Longest wait for request sizes after load + scroll (WO-B27-090). */
const SIZES_WAIT_MS = 3_000;

export async function render(
  browser: Browser,
  req: RenderRequest,
): Promise<RenderResponse> {
  const started = Date.now();
  const context = await browser.newContext({
    ...VIEWPORTS[req.viewport],
    javaScriptEnabled: req.javascript,
  });
  try {
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const log: Request[] = [];
    const statusOf = new Map<Request, number>();
    const abortedOf = new Map<Request, AbortReason>();
    // WO-B19-004: robots-blocked same-host requests, aborted to measure their effect.
    const abortUrls = new Set(req.abortUrls ?? []);
    // Record every request; abort beacons (when asked) and media bodies.
    await page.route("**/*", (route) => {
      const request = route.request();
      const reason = abortUrls.has(request.url())
        ? "robots"
        : classifyRequest(
            request.url(),
            request.resourceType(),
            req.blockBeacons,
          );
      if (!reason) return route.continue();
      abortedOf.set(request, reason);
      return route.abort("blockedbyclient");
    });
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text().slice(0, 500));
    });
    page.on("response", (r) => statusOf.set(r.request(), r.status()));
    page.on("request", (r) => log.push(r));
    // Playwright's TimeoutError (name "TimeoutError") maps to 504 in server.ts.
    const response = await page.goto(req.url, {
      waitUntil: "load",
      timeout: req.timeoutMs,
    });
    // Resource Timing, read right after load: what started before the load
    // event (P7-04 wants tags scheduled after load/interaction). Entries still
    // in flight are absent, so they count as not-before-load (no false OPEN).
    const beforeLoad = new Set(
      await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0];
        const cut =
          nav instanceof PerformanceNavigationTiming && nav.loadEventStart > 0
            ? nav.loadEventStart
            : Number.POSITIVE_INFINITY;
        return performance
          .getEntriesByType("resource")
          .filter((e) => e.startTime < cut)
          .map((e) => e.name);
      }),
    );
    const inspected = await page.evaluate(inspectPage, VIDEO_EMBED.source);
    // Before the scroll: afterwards the viewport shows the end of the page.
    const firstScreen =
      req.screenshot === "firstScreen" ? await page.screenshot() : null;
    if (req.scrollToEnd) await scrollToEnd(page);
    // Scroll-started animations settle while the request sizes come in.
    const settled =
      req.axe && req.javascript ? settleAnimations(page) : undefined;
    // Resource Timing after scroll: bytes over the wire (0 when cross-origin
    // without Timing-Allow-Origin → fall back to Playwright sizes) + protocol.
    const timing = new Map(
      await page.evaluate(() =>
        [
          ...performance.getEntriesByType("navigation"),
          ...performance.getEntriesByType("resource"),
        ]
          .filter((e) => e instanceof PerformanceResourceTiming)
          .map(
            (t) =>
              [
                t.name,
                { bytes: t.transferSize, protocol: t.nextHopProtocol || null },
              ] as const,
          ),
      ),
    );
    // `Request.sizes()` waits for the body to finish; a tag fetch that never
    // finishes (WO-B27-090: Pinterest / Google Ads conversions) would hold the
    // render past its deadline. One shared wait, then the size is unknown.
    const sizesCut = new Promise<null>((r) =>
      setTimeout(() => r(null), SIZES_WAIT_MS).unref(),
    );
    const sizes = await Promise.all(
      log.map(async (r) => {
        if (abortedOf.has(r)) return null;
        const t = timing.get(r.url());
        if (t && t.bytes > 0) return t.bytes;
        const s = await Promise.race([r.sizes().catch(() => null), sizesCut]);
        return s ? s.responseBodySize + s.responseHeadersSize : null;
      }),
    );
    const picture =
      firstScreen ??
      (req.screenshot === "fullPage"
        ? await page.screenshot({ fullPage: true })
        : null);
    const screenshot = picture?.toString("base64") ?? null;
    const html = await page.content();
    // Everything the checks read is taken here; axe runs last, and nothing
    // that happens while it runs gets into these facts.
    const facts = {
      finalUrl: page.url(),
      status: response?.status() ?? null,
      html,
      screenshotPng: screenshot,
      consoleErrors: [...consoleErrors],
      requests: sizes.map((transferBytes, i) => {
        const r = log[i];
        return {
          url: r.url(),
          resourceType: r.resourceType(),
          status: statusOf.get(r) ?? null,
          beforeLoad: beforeLoad.has(r.url()),
          transferBytes,
          aborted: abortedOf.get(r) ?? null,
          protocol: timing.get(r.url())?.protocol ?? null,
        };
      }),
      ...inspected,
    };
    const axe =
      settled !== undefined
        ? await Promise.race([
            settled.then(() => analyzePage(page)).catch(() => null),
            new Promise<null>((r) =>
              setTimeout(() => r(null), AXE_WAIT_MS).unref(),
            ),
          ])
        : undefined;
    return {
      ...facts,
      ...(axe === undefined ? {} : { axe }),
      timingMs: Date.now() - started,
    };
  } finally {
    await context.close();
  }
}
