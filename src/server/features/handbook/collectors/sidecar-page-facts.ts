import type { PageSnapshot } from "@/server/features/handbook/contracts/collectors";
import type {
  AxeData,
  RenderData,
} from "@/server/features/handbook/contracts/render-data";
import type {
  AxeResponse,
  RenderResponse,
} from "@/server/features/handbook/contracts/sidecar";
import {
  isJsOnly,
  isWordDrift,
} from "@/server/features/handbook/checks/render-parity";
import { extractHtmlFacts } from "@/server/features/handbook/engine/html-facts";
import { withoutSuggestions } from "@/server/features/handbook/engine/suggestion-blocks";
import { nodeText } from "./sidecar-effects";

/** One page's axe facts as the checks read them. */
export const axePage = (
  url: string,
  result: Pick<AxeResponse, "violations">,
): AxeData["pages"][number] => ({
  url,
  violations: result.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.length,
    sampleTargets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
    sampleTexts: v.nodes.slice(0, 3).map((n) => nodeText(n.html)),
  })),
});

/**
 * Does any check quote this page's JS-off view? Yes for the first sample of
 * every template (hidden-text escalation, pass evidence), for a page with
 * text at opacity:0, and where server and rendered text or forms differ
 * (P2-01, P2-02, P2-07, P2-08, P2-09 name those pages).
 */
export function jsOffNeeded(
  raw: PageSnapshot | undefined,
  js: RenderResponse,
  facts: ReturnType<typeof extractHtmlFacts>,
  firstSample: boolean,
): boolean {
  return (
    !raw ||
    firstSample ||
    js.opacityZeroWords > 0 ||
    isWordDrift(raw.wordsRaw, facts.words) ||
    Math.abs(facts.words - raw.wordsRaw) >= 100 ||
    raw.wordsRaw < 50 ||
    raw.markup.counts.forms !== facts.markup.counts.forms
  );
}

/**
 * The stored JS-off view: the browser's, else the server HTML standing in for
 * it. `opacityZeroWords` is left out then: nothing was measured.
 */
export const jsOffView = (
  opened: RenderResponse | null,
  raw: PageSnapshot | undefined,
  nojsKey: string,
): RenderData["pages"][number]["noJs"] =>
  opened
    ? {
        status: opened.status,
        nojsKey,
        words: extractHtmlFacts(opened.html, opened.finalUrl).words,
        opacityZeroWords: opened.opacityZeroWords,
      }
    : {
        status: raw?.status ?? null,
        nojsKey,
        words: raw?.wordsRaw ?? 0,
      };

/**
 * Words of suggestion blocks JavaScript adds, on a page P2-01 would open for
 * (B33 WO-001). Nothing when the server HTML holds them already.
 */
export function suggestionWords(
  raw: PageSnapshot | undefined,
  rendered: { html: string; words: number },
  jsOffHtml: string | undefined,
): { suggestionWords?: number } {
  if (!raw || !jsOffHtml || !isJsOnly(raw.wordsRaw, rendered.words)) return {};
  const added =
    withoutSuggestions(rendered.html).words -
    withoutSuggestions(jsOffHtml).words;
  return added > 0 ? { suggestionWords: added } : {};
}
