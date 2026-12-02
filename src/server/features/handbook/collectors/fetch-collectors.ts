import { XMLParser } from "fast-xml-parser";
import { sort } from "remeda";
import { decide, parseRobots } from "@/server/features/handbook/engine/robots";
import { siblingHosts } from "@/server/features/handbook/engine/safe-fetch";
import { extractHtmlFacts } from "@/server/features/handbook/engine/html-facts";
import {
  retryAfterMs,
  sleep,
  withRetry,
} from "@/server/features/handbook/engine/transient-retry";
import {
  MD_MIRROR_CAP,
  mdMirrorTrigger,
} from "@/server/features/handbook/engine/escalations";
import {
  BOT_USER_AGENTS,
  type CollectedData,
  type Collector,
  type CollectorContext,
  type LlmsData,
  type RobotsDecision,
  type RobotsHost,
  type SafeFetchResult,
  type SitemapData,
  type UrlVariantKind,
  type VariantsData,
} from "@/server/features/handbook/contracts/collectors";
import { sectionOf } from "@/server/features/handbook/engine/url-section";

/** Bot tokens whose robots.txt group is evaluated (handbook §18). */
export const ROBOTS_BOT_TOKENS = [
  ...Object.keys(BOT_USER_AGENTS),
  "Google-Extended",
  "Applebot",
  "Applebot-Extended",
  "ChatGPT-User",
  "Claude-SearchBot",
  "Claude-User",
  "Perplexity-User",
  "CCBot",
  "Bytespider",
  "Amazonbot",
  "meta-externalagent",
] as const;

/** Wait before the one retry of robots.txt and each sitemap. */
const SITEMAP_RETRY_MS = 2000;

const ROBOTS_PATHS = ["/", "/llms.txt", "/sitemap.xml"];
const MAX_SITEMAPS = 50;
const MAX_SITEMAP_URLS = 50_000;

export async function tryFetch(
  ctx: CollectorContext,
  url: string,
  init?: Parameters<CollectorContext["fetch"]>[1],
): Promise<SafeFetchResult | null> {
  try {
    return await ctx.fetch(url, init);
  } catch (error) {
    ctx.log("handbook.collector.fetch_failed", { url, error: String(error) });
    return null;
  }
}

const header = (res: SafeFetchResult, name: string) =>
  res.headers.find(([k]) => k === name)?.[1] ?? null;

const bytesOf = (text: string) => new TextEncoder().encode(text);

export const robotsCollector: Collector<"robots"> = {
  key: "robots",
  dependsOn: [],
  async collect(ctx) {
    const hosts: RobotsHost[] = [];
    const decisions: RobotsDecision[] = [];
    const origin = new URL(ctx.origin);
    for (const host of siblingHosts(origin.host)) {
      const url = `${origin.protocol}//${host}/robots.txt`;
      // One retry on a network failure or 5xx: a timed-out robots.txt read
      // as "no Sitemap: line" on bluetreefunding.com (WO-B21-006).
      const res = await withRetry(
        () => tryFetch(ctx, url, { maxRedirects: 0 }),
        {
          tries: 2,
          retryable: (r) => !r || r.status >= 500,
          wait: () => sleep(SITEMAP_RETRY_MS),
        },
      );
      if (!res) {
        // The origin's own robots.txt decides every robots check; a sibling
        // host's answer (often a 301) is no substitute.
        if (host === origin.host) {
          return {
            status: "unavailable",
            reason: `robots.txt fetch failed on ${host}`,
          };
        }
        continue;
      }
      const ok = res.status === 200;
      const parsed = parseRobots(ok ? res.body : "");
      const storageKey = ok
        ? await ctx.storeBody("robotsTxt", url, bytesOf(res.body), "text/plain")
        : null;
      hosts.push({
        host,
        status: res.status,
        storageKey,
        groups: parsed.groups,
        sitemaps: parsed.sitemaps,
        parseWarnings: parsed.warnings,
      });
      for (const bot of ROBOTS_BOT_TOKENS) {
        for (const path of ROBOTS_PATHS) {
          // robots path: fixed ROBOTS_PATHS samples carry no query string.
          decisions.push(decide(host, parsed.groups, bot, path));
        }
      }
    }
    if (hosts.length === 0) {
      return {
        status: "unavailable",
        reason: "robots.txt fetch failed on every host",
      };
    }
    return { status: "ok", hosts, decisions };
  },
};

const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false });

function asArray(value: unknown): unknown[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

export const sitemapCollector: Collector<"sitemap"> = {
  key: "sitemap",
  dependsOn: ["robots"],
  async collect(ctx, collected) {
    const declared =
      collected.robots?.status === "ok"
        ? collected.robots.hosts.flatMap((h) => h.sitemaps)
        : [];
    const queue =
      declared.length > 0
        ? [...declared]
        : [new URL("/sitemap.xml", ctx.origin).href];
    const sources: SitemapData["sources"][number][] = [];
    const urls: SitemapData["urls"][number][] = [];
    const seen = new Set<string>();
    while (queue.length > 0 && sources.length < MAX_SITEMAPS) {
      const url = queue.shift() ?? "";
      if (seen.has(url)) continue;
      seen.add(url);
      // One retry on 5xx: a transient 503 on the sitemap drops every
      // sitemap-only URL from the crawl (WO-B11-091).
      const res = await withRetry(() => tryFetch(ctx, url), {
        tries: 2,
        retryable: (r) => !!r && r.status >= 500 && r.status <= 599,
        wait: () => sleep(SITEMAP_RETRY_MS),
      });
      if (!res || res.status !== 200) {
        const error = res
          ? `HTTP ${res.status}`
          : "fetch failed or out of scope";
        sources.push({
          url,
          status: res?.status ?? 0,
          kind: "invalid",
          storageKey: null,
          errors: [error],
        });
        continue;
      }
      const body = bytesOf(res.body);
      const storageKey = await ctx.storeBody(
        "sitemap",
        url,
        body,
        "application/xml",
      );
      const parsed = res.truncated
        ? salvageSitemapXml(res.body)
        : parseSitemapXml(res.body);
      queue.push(...parsed.children);
      for (const entry of parsed.entries) {
        if (urls.length < MAX_SITEMAP_URLS)
          urls.push({ ...entry, source: url });
      }
      sources.push({
        url,
        status: res.status,
        kind: parsed.kind,
        storageKey,
        errors: parsed.errors,
        // WO-B28-002 #8: per-file size (Content-Length, else the bytes read)
        // and <url> count for the 50 MB / 50,000 sitemap limits.
        bytes: declaredBytes(res.headers) ?? body.byteLength,
        urlCount: parsed.entries.length,
        ...(res.truncated ? { truncated: true as const } : {}),
      });
    }
    return { status: "ok", sources, urls };
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const textOf = (value: unknown) =>
  typeof value === "string" ? value.trim() : null;

const declaredBytes = (headers: ReadonlyArray<readonly [string, string]>) => {
  const value = headers.find(
    ([k]) => k.toLowerCase() === "content-length",
  )?.[1];
  const n = Number(value);
  return value && Number.isFinite(n) ? n : null;
};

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
function salvageSitemapXml(body: string) {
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
function parseSitemapXml(body: string) {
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

const MD_MIRROR_BASE = 5;

const mdMirrorUrl = (pageUrl: string) => {
  const u = new URL(pageUrl);
  return u.pathname.endsWith("/")
    ? `${u.origin}${u.pathname}index.html.md`
    : `${u.origin}${u.pathname}.md`;
};

const MD_LINK = /\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g;

export const llmsCollector: Collector<"llms"> = {
  key: "llms",
  dependsOn: ["pages"],
  async collect(ctx, collected) {
    const files: LlmsData["files"][number][] = [];
    for (const path of ["/llms.txt", "/llms-full.txt"]) {
      const url = new URL(path, ctx.origin).href;
      const res = await tryFetch(ctx, url, { maxRedirects: 0 });
      if (!res) continue;
      const ok = res.status === 200;
      const links = ok
        ? [...res.body.matchAll(MD_LINK)].map(
            (m) => new URL(m[1] ?? "", ctx.origin).href,
          )
        : [];
      files.push({
        url,
        status: res.status,
        contentType: header(res, "content-type"),
        storageKey: ok
          ? await ctx.storeBody("llmsTxt", url, bytesOf(res.body), "text/plain")
          : null,
        links,
        ...(ok ? { text: res.body.slice(0, 20_000) } : {}),
      });
    }
    const snapshots =
      collected.pages?.status === "ok" ? collected.pages.snapshots : [];
    const mdMirrors: LlmsData["mdMirrors"][number][] = [];
    const seen = new Set<string>();
    const probeMirrors = async (pages: typeof snapshots) => {
      for (const page of pages) {
        const mdUrl = mdMirrorUrl(page.finalUrl);
        if (seen.has(mdUrl)) continue;
        seen.add(mdUrl);
        const res = await tryFetch(ctx, mdUrl, { maxRedirects: 0 });
        mdMirrors.push({
          pageUrl: page.url,
          mdUrl,
          status: res?.status ?? 0,
          headers: res?.headers ?? [],
        });
      }
    };
    await probeMirrors(snapshots.slice(0, MD_MIRROR_BASE));
    // Escalation (FULL-READ §4 row 4, WO-B9-014): llms.txt or any mirror
    // answering 200 → probe the mirror of every live page, cap 200.
    const because = mdMirrorTrigger({ files, mdMirrors });
    if (because) {
      const rest = snapshots
        .slice(MD_MIRROR_BASE)
        .filter((s) => s.status === 200)
        .slice(0, MD_MIRROR_CAP - mdMirrors.length);
      ctx.log("handbook.md_mirror.escalate", { because, pages: rest.length });
      await probeMirrors(rest);
    }
    return { status: "ok", files, mdMirrors };
  },
};

/** Soft-404 section probes per run (WO-B30-003): ≤ 10 extra requests. */
const MAX_SECTION_PROBES = 10;

/** Sections holding ≥ 2 crawled pages, largest first, at most 10. */
function sectionsToProbe(collected: Partial<CollectedData>): string[] {
  if (collected.pages?.status !== "ok") return [];
  const counts = new Map<string, number>();
  for (const s of collected.pages.snapshots) {
    const section = s.status === 200 ? sectionOf(s.url) : null;
    if (section) counts.set(section, (counts.get(section) ?? 0) + 1);
  }
  return sort(
    [...counts].filter(([, n]) => n >= 2),
    (a, b) => b[1] - a[1],
  )
    .slice(0, MAX_SECTION_PROBES)
    .map(([section]) => section);
}

export const variantsCollector: Collector<"variants"> = {
  key: "variants",
  dependsOn: ["pages"],
  async collect(ctx, collected) {
    const origin = new URL(ctx.origin);
    const [apex, www] = siblingHosts(origin.host);
    const inner =
      collected.pages?.status === "ok"
        ? collected.pages.snapshots.find(
            (s) => s.status === 200 && new URL(s.finalUrl).pathname.length > 1,
          )
        : undefined;
    const unknown = `handbook-probe-${Date.now().toString(36)}-not-found`;
    const probes: [VariantsData["probes"][number]["kind"], string][] = [
      ["http-apex", `http://${apex}/`],
      ["http-www", `http://${www}/`],
      ["https-apex", `https://${apex}/`],
      ["https-www", `https://${www}/`],
      ["index-html", `${origin.origin}/index.html`],
      ["unknown-path", `${origin.origin}/${unknown}`],
      // WO-B30-003: one unknown path under each section (P3-10).
      ...sectionsToProbe(collected).map((section): [UrlVariantKind, string] => [
        "unknown-path",
        `${origin.origin}/${section}/${unknown}`,
      ]),
      ["paginated-home", `${origin.origin}/page/2/`],
    ];
    if (inner) {
      const u = new URL(inner.finalUrl);
      const toggled = u.pathname.endsWith("/")
        ? u.pathname.slice(0, -1)
        : `${u.pathname}/`;
      probes.push([
        u.pathname.endsWith("/") ? "no-trailing-slash" : "trailing-slash",
        `${u.origin}${toggled}`,
      ]);
      if (/[a-z]/.test(u.pathname)) {
        probes.push([
          "uppercase-path",
          `${u.origin}${u.pathname.toUpperCase()}`,
        ]);
      }
    }
    const out: VariantsData["probes"][number][] = [];
    for (const [kind, url] of probes) {
      // One retry on 429: the probes run right after the crawl, and a
      // throttled answer says nothing about the variant (salonvata, B15).
      const res = await withRetry(() => tryFetch(ctx, url), {
        tries: 2,
        retryable: (r) => r?.status === 429,
        wait: (_next, last) => sleep(last ? retryAfterMs(last) : 0),
      });
      if (res) {
        const facts = extractHtmlFacts(res.body, res.finalUrl);
        out.push({
          kind,
          url,
          finalUrl: res.finalUrl,
          status: res.status,
          redirectChain: res.redirectChain,
          title: facts.head.title,
          words: facts.words,
        });
      }
    }
    return { status: "ok", probes: out };
  },
};
