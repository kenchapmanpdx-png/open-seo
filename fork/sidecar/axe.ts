import type { Browser, Page } from "@playwright/test";
import type { z } from "zod";
import type {
  axeRequestSchema,
  AxeResponse,
} from "../../src/server/features/handbook/contracts/sidecar";
import { classifyRequest } from "./classify";
import { scrollToEnd, VIEWPORTS } from "./page";

/**
 * axe-core via @axe-core/playwright after a full-page scroll (handbook §8:
 * lazy sections must be in the DOM) and once the animations it started end. The module is loaded at runtime from
 * the sidecar's own package (not a root dependency).
 */
type AxeBuilderCtor = new (opts: { page: Page }) => {
  analyze(): Promise<{
    testEngine: { version: string };
    violations: AxeResponse["violations"];
  }>;
};

const AXE_MODULE = "@axe-core/playwright";

/** Longest wait for scroll-started animations before axe runs (WO-B26-004). */
const SETTLE_MS = 3_000;

/**
 * Waits until no CSS animation or transition is running, capped at
 * SETTLE_MS. Reveal-on-scroll libraries (AOS, Framer) fade text in from
 * opacity 0 when the scroll reaches it; axe run mid-fade reads the blended
 * colour and reports low contrast that the page does not have at rest.
 * Infinite animations never finish; the cap ends the wait.
 */
export async function settleAnimations(page: Page) {
  await page
    .waitForFunction(
      () =>
        document.getAnimations().every(
          (a) =>
            a.playState === "finished" ||
            a.playState === "idle" ||
            // An endless animation (ticker, spinner) never settles: waiting
            // for it only burned the whole cap on every page.
            a.effect?.getComputedTiming().iterations === Infinity,
        ),
      undefined,
      { timeout: SETTLE_MS, polling: 100 },
    )
    .catch(() => undefined);
}

/** axe on a page that is already loaded, scrolled and settled. */
export async function analyzePage(page: Page) {
  const mod: unknown = await import(AXE_MODULE);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- runtime-only sidecar dependency, not installed at the repo root
  const { default: AxeBuilder } = mod as { default: AxeBuilderCtor };
  const result = await new AxeBuilder({ page }).analyze();
  return {
    axeVersion: result.testEngine.version,
    violations: result.violations.map((v) => ({
      id: v.id,
      impact: v.impact ?? null,
      help: v.help,
      helpUrl: v.helpUrl,
      nodes: v.nodes.map((n) => ({
        target: n.target.map(String),
        html: n.html.slice(0, 1000),
      })),
    })),
  };
}

export async function runAxe(
  browser: Browser,
  req: z.output<typeof axeRequestSchema>,
): Promise<AxeResponse> {
  const context = await browser.newContext(VIEWPORTS[req.viewport]);
  try {
    const page = await context.newPage();
    // Like the render: an audit never fires the site's own tags (ADR-021).
    await page.route("**/*", (route) => {
      const request = route.request();
      return classifyRequest(request.url(), request.resourceType(), true)
        ? route.abort("blockedbyclient")
        : route.continue();
    });
    await page.goto(req.url, { waitUntil: "load", timeout: 30_000 });
    await scrollToEnd(page);
    await settleAnimations(page);
    return { url: page.url(), ...(await analyzePage(page)) };
  } finally {
    await context.close();
  }
}
