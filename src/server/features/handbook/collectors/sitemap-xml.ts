import { XMLParser } from "fast-xml-parser";

/** Sitemap XML reading for the sitemap collector (split from fetch-collectors). */
const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false });

function asArray(value: unknown): unknown[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const textOf = (value: unknown) =>
  typeof value === "string" ? value.trim() : null;

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/**
 * WO-B28-002 #8: a sitemap past the fetch byte cap cannot be parsed as XML;
 * its `<loc>` values up to the cap are still read (the file is not broken,
 * the app stopped reading). Root by the first `<sitemapindex` / `<urlset`.
 */
export function salvageSitemapXml(body: string) {
  const locs = [...body.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) =>
    m[1].replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => XML_ENTITIES[e]),
  );
  const index = /<sitemapindex[\s>]/.test(body);
  return {
    kind: index ? ("index" as const) : ("urlset" as const),
    entries: index ? [] : locs.map((loc) => ({ loc, lastmod: null })),
    children: index ? locs : [],
    errors: [] as string[],
  };
}

/** `<urlset>` → entries; `<sitemapindex>` → child sitemap URLs. */
export function parseSitemapXml(body: string) {
  const entries: { loc: string; lastmod: string | null }[] = [];
  const children: string[] = [];
  let doc: unknown;
  try {
    doc = xml.parse(body);
  } catch (error) {
    return {
      kind: "invalid" as const,
      entries,
      children,
      errors: [`XML parse error: ${String(error)}`],
    };
  }
  const root = isRecord(doc) ? doc : {};
  const index = root.sitemapindex;
  const urlset = root.urlset;
  if (isRecord(index)) {
    for (const s of asArray(index.sitemap).filter(isRecord)) {
      const loc = textOf(s.loc);
      if (loc) children.push(loc);
    }
    return { kind: "index" as const, entries, children, errors: [] };
  }
  if (isRecord(urlset)) {
    for (const u of asArray(urlset.url).filter(isRecord)) {
      const loc = textOf(u.loc);
      if (loc) entries.push({ loc, lastmod: textOf(u.lastmod) });
    }
    return { kind: "urlset" as const, entries, children, errors: [] };
  }
  return {
    kind: "invalid" as const,
    entries,
    children,
    errors: ["root element is neither <urlset> nor <sitemapindex>"],
  };
}
