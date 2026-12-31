import { DomUtils, parseDocument } from "htmlparser2";
import { sort } from "remeda";

/**
 * Suggestion blocks (B33 WO-001): "You may also like", related products,
 * recently viewed. They link to other pages and say nothing about this one,
 * so text that is missing only there is not the page's core content (P2-01,
 * P3-20). A block is found by its element name, id or class
 * (`<product-recommendations>`, `related-products`), or by a heading that
 * opens it. An element holding the page's <h1> or <main> is never a block.
 */
const NAMED =
  /(?:^|[-_])(?:recommendations?|recently-viewed|cross-?sells?|up-?sells?|frequently-bought|you-(?:may|might)-(?:also-)?like|(?:also|people|customers)-(?:like|bought|viewed)|(?:related|recommended|similar|suggested)-(?:products?|items?|posts?|articles?|reads?|content))(?:$|[-_])/i;
const HEADING =
  /^(?:you (?:may|might) (?:also|be interested)|(?:related|similar|recommended|suggested) (?:products?|items?|posts?|articles?)\b|recommended for you|(?:customers|people|others) also (?:bought|viewed|liked)|frequently bought together|recently viewed|more like this|complete the look|pairs well with)/i;
const HEADING_TAGS = new Set(["h2", "h3", "h4", "h5", "h6"]);
const SKIPPED = new Set(["script", "style", "noscript", "template", "svg"]);

type El = NonNullable<ReturnType<typeof DomUtils.findOne>>;
type Node = El["children"][number];

const text = (node: Node): string => {
  if (DomUtils.isText(node)) return node.data;
  if (!DomUtils.hasChildren(node)) return "";
  if (DomUtils.isTag(node) && SKIPPED.has(node.name)) return "";
  return node.children.map((child) => text(child)).join(" ");
};
const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean).length;

const holdsPage = (el: El) =>
  DomUtils.findOne((e) => e.name === "h1" || e.name === "main", [el], true) !==
  null;

const named = (el: El) =>
  [el.name, el.attribs.id ?? "", ...(el.attribs.class ?? "").split(/\s+/)].some(
    (token) => NAMED.test(token),
  );

const level = (el: El) => Number(/^h([1-6])$/.exec(el.name)?.[1] ?? 9);

/** Another section of the page starts inside: an <h2>, or a heading above `heading`. */
const holdsOtherSection = (el: El, heading: El) =>
  DomUtils.findOne(
    (e) => e !== heading && (level(e) <= 2 || level(e) < level(heading)),
    el.children,
    true,
  ) !== null;

/**
 * The largest element that the heading opens: nothing is said before it, and
 * no other section starts in it.
 */
function openedBy(heading: El): El | null {
  let block: El | null = null;
  let at = heading;
  while (at.parent && DomUtils.isTag(at.parent)) {
    const parent = at.parent;
    const before = parent.children.slice(0, parent.children.indexOf(at));
    if (before.some((n) => wordsOf(text(n)) > 0)) break;
    if (parent.name === "body" || holdsPage(parent)) break;
    if (holdsOtherSection(parent, heading)) break;
    block = parent;
    at = parent;
  }
  return block;
}

/** The HTML without its suggestion blocks, and how many words they held. */
export function withoutSuggestions(html: string): {
  html: string;
  words: number;
} {
  const doc = parseDocument(html, {
    withStartIndices: true,
    withEndIndices: true,
  });
  const blocks = new Set<El>();
  for (const el of DomUtils.findAll(() => true, doc.children)) {
    if (SKIPPED.has(el.name) || el.name === "body" || el.name === "html")
      continue;
    if (named(el) && !holdsPage(el)) blocks.add(el);
    else if (HEADING_TAGS.has(el.name) && HEADING.test(text(el).trim())) {
      const block = openedBy(el);
      if (block) blocks.add(block);
    }
  }
  const outer = [...blocks].filter((el) => {
    let up = el.parent;
    while (up && DomUtils.isTag(up)) {
      if (blocks.has(up)) return false;
      up = up.parent;
    }
    return true;
  });
  let words = 0;
  let out = html;
  // Last block first, so the earlier positions stay valid.
  for (const el of sort(
    outer,
    (a, b) => (b.startIndex ?? 0) - (a.startIndex ?? 0),
  )) {
    if (el.startIndex === null || el.endIndex === null) continue;
    words += wordsOf(text(el));
    out = out.slice(0, el.startIndex) + out.slice(el.endIndex + 1);
  }
  return { html: out, words };
}
