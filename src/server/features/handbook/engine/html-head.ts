import type { HtmlFacts } from "./html-facts";

/**
 * WO-B30-001: several robots metas (generic or per bot) are one directive set,
 * so their directives are merged instead of the last tag winning. Checks read
 * the merged list; a restrictive directive in any tag stays visible.
 */
const mergeDirectives = (prior: string | null | undefined, content: string) => {
  if (prior == null) return content;
  const seen = new Set(prior.split(",").map((d) => d.trim().toLowerCase()));
  const added = content
    .split(",")
    .map((d) => d.trim())
    .filter((d) => d && !seen.has(d.toLowerCase()));
  return [prior, ...added].filter(Boolean).join(", ");
};

/** `<meta>` and `<link>` readers of `extractHtmlFacts` (split out: max-lines). */
export function readMeta(
  head: HtmlFacts["head"],
  attrs: Record<string, string>,
) {
  // `http-equiv` metas keep their own prefix ("http-equiv:refresh", SUPP-23).
  const key = (
    attrs.name ??
    attrs.property ??
    (attrs["http-equiv"] ? `http-equiv:${attrs["http-equiv"]}` : "")
  ).toLowerCase();
  const content = attrs.content ?? "";
  if (key === "description" && head.metaDescription === null)
    head.metaDescription = content;
  else if (key === "robots")
    head.robotsMeta = mergeDirectives(head.robotsMeta, content);
  else if (key === "viewport") head.viewport = content;
  else if (key.startsWith("og:")) head.og[key.slice(3)] = content;
  else if (key.startsWith("twitter:")) head.twitter[key.slice(8)] = content;
  else if (/bot/.test(key))
    head.meta[key] = mergeDirectives(head.meta[key], content);
  else if (key) head.meta[key] = content;
  // WO-B28-002 #11: `<meta charset>` has no name; kept under `charset`.
  else if (attrs.charset) head.meta.charset = attrs.charset;
}

export function readLink(
  head: HtmlFacts["head"],
  hreflang: { lang: string; href: string }[],
  attrs: Record<string, string>,
  resolve: (href: string) => string,
) {
  const href = attrs.href ?? "";
  const rel = (attrs.rel ?? "").toLowerCase().split(/\s+/);
  if (rel.includes("canonical") && head.canonical === null)
    head.canonical = resolve(href);
  if (rel.includes("alternate") && attrs.hreflang)
    hreflang.push({ lang: attrs.hreflang, href: resolve(href) });
}

/** WO-B28-002 #7: `<title>` tags outside SVG, meta descriptions, distinct canonicals. */
type TagCounter = {
  title: number;
  description: number;
  canonicals: Set<string>;
};

export const newTagCounter = (): TagCounter => ({
  title: 0,
  description: 0,
  canonicals: new Set(),
});

export function countHeadTag(
  counter: TagCounter,
  name: string,
  attrs: Record<string, string>,
  stack: readonly string[],
  resolve: (href: string) => string,
) {
  if (name === "title" && !stack.includes("svg")) counter.title += 1;
  if (name === "meta" && attrs.name?.toLowerCase() === "description")
    counter.description += 1;
  if (name === "link" && attrs.href && /\bcanonical\b/i.test(attrs.rel ?? ""))
    counter.canonicals.add(resolve(attrs.href));
}

export const tagCounts = (counter: TagCounter) => ({
  title: counter.title,
  description: counter.description,
  canonical: counter.canonicals.size,
});
