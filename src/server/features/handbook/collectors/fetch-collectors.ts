import { sort } from "remeda";
import { parseSitemapXml, salvageSitemapXml } from "./sitemap-xml";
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

const FALLBACK_SITEMAP_PATHS = [
  "/sitemap.xml",
  "/sitemap_index.xml",
  "/wp-sitemap.xml",
];

export const sitemapCollector: Collector<"sitemap"> = {
  key: "sitemap",
  dependsOn: ["robots"],
  async collect(ctx, collected) {
    const declared =
      collected.robots?.status === "ok"
        ? collected.robots.hosts.flatMap((h) => h.sitemaps)
        : [];
    // B31 WO-001: when the declared locations hold no sitemap, the usual
    // ones are tried in turn (apexhm.com: robots.txt names a 404 while
    // /sitemap_index.xml lists 25 pages linked nowhere). The first that
    // answers with a sitemap wins; the misses before it are not recorded.
    const fallbacks = FALLBACK_SITEMAP_PATHS.map(
      (path) => new URL(path, ctx.origin).href,
    ).filter((url) => !declared.includes(url));
    const queue = [...declared];
    const misses: SitemapData["sources"][number][] = [];
    const found = () => sources.some((s) => s.kind !== "invalid");
    const sources: SitemapData["sources"][number][] = [];
    const urls: SitemapData["urls"][number][] = [];
    const seen = new Set<string>();
    for (;;) {
      const fallback = queue.length === 0 && !found();
      const url = queue.shift() ?? (fallback ? fallbacks.shift() : undefined);
      if (url === undefined || sources.length >= MAX_SITEMAPS) break;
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
        (fallback ? misses : sources).push({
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
    // No sitemap anywhere: every location tried is evidence for P3-12.
    if (!found()) sources.push(...misses);
    return { status: "ok", sources, urls };
  },
};

const declaredBytes = (headers: ReadonlyArray<readonly [string, string]>) => {
  const value = headers.find(
    ([k]) => k.toLowerCase() === "content-length",
  )?.[1];
  const n = Number(value);
  return value && Number.isFinite(n) ? n : null;
};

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

/** Smartphone browser agent for the device probe (WO-B31-013). */
const SMARTPHONE_UA =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const DEVICE_DIFF_SHOWN = 10;

/** `/` plus the first sample of the 2 largest templates (not `/`). */
function deviceTargets(
  origin: URL,
  collected: Partial<CollectedData>,
): string[] {
  const home = `${origin.origin}/`;
  const templates =
    collected.templates?.status === "ok" ? collected.templates.templates : [];
  const samples = sort([...templates], (a, b) => b.urls.length - a.urls.length)
    .map((t) => t.samples[0]?.url)
    .filter((u): u is string => !!u && u !== home);
  return [home, ...new Set(samples)].slice(0, 3);
}

/** Same-host `<a href>` URLs (hash and query dropped). */
function sameHostLinks(html: string, base: string): Set<string> {
  const host = new URL(base).hostname.replace(/^www\./, "");
  const out = new Set<string>();
  for (const l of extractHtmlFacts(html, base).links) {
    try {
      const u = new URL(l.href, base);
      if (u.hostname.replace(/^www\./, "") !== host) continue;
      if (!/^https?:$/.test(u.protocol)) continue;
      out.add(`${u.origin}${u.pathname}`);
    } catch {
      // not a URL
    }
  }
  return out;
}

/**
 * Device probe (WO-B31-013, SUPP-33): each target fetched twice with a
 * unique query string (cache miss) as the Handbook agent and as a
 * smartphone browser; ≤ 6 requests. Revert phrase "no device probe".
 */
async function deviceProbe(
  ctx: CollectorContext,
  collected: Partial<CollectedData>,
): Promise<NonNullable<VariantsData["device"]>> {
  const origin = new URL(ctx.origin);
  const tag = ctx.runId.replace(/[^a-z0-9]/gi, "").slice(0, 8);
  const snaps =
    collected.pages?.status === "ok" ? collected.pages.snapshots : [];
  const out: NonNullable<VariantsData["device"]>[number][] = [];
  for (const url of deviceTargets(origin, collected)) {
    const probeUrl = (suffix: string) => {
      const u = new URL(url);
      u.searchParams.set("hb-device", `${tag}-${suffix}`);
      return u.href;
    };
    const desktop = await tryFetch(ctx, probeUrl("d"));
    const mobile = await tryFetch(ctx, probeUrl("m"), {
      userAgent: SMARTPHONE_UA,
    });
    const ok = (r: SafeFetchResult | null) =>
      r && r.status === 200 ? sameHostLinks(r.body, r.finalUrl) : null;
    const d = ok(desktop);
    const m = ok(mobile);
    const differing =
      d && m
        ? [
            ...[...d].filter((x) => !m.has(x)),
            ...[...m].filter((x) => !d.has(x)),
          ]
        : [];
    const snap = snaps.find((s) => s.url === url || s.finalUrl === url);
    const varyOf = (h: ReadonlyArray<readonly [string, string]> | undefined) =>
      h?.find(([k]) => k.toLowerCase() === "vary")?.[1] ?? null;
    out.push({
      url,
      vary: snap?.headers ? varyOf(snap.headers) : varyOf(desktop?.headers),
      desktopLinks: d?.size ?? null,
      mobileLinks: m?.size ?? null,
      differing: differing.slice(0, DEVICE_DIFF_SHOWN),
    });
  }
  return out;
}

export const variantsCollector: Collector<"variants"> = {
  key: "variants",
  dependsOn: ["pages", "templates"],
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
    return {
      status: "ok",
      probes: out,
      device: await deviceProbe(ctx, collected),
    };
  },
};
