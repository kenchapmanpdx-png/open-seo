import type { HandbookCheck } from "@/server/features/handbook/contracts/check";
import type { PageSnapshot } from "@/server/features/handbook/contracts/collectors";
import { decide } from "@/server/features/handbook/engine/robots";
import { createResult, normalizeUrl, originUrl, parseUrl } from "./support";

/**
 * SUPP-01 / SUPP-02 (ADR-020, FULL-READ §6, handbook §12): links whose
 * anchor text says nothing about the target ("Read more", "Click here",
 * "Learn more", "Find out more"; an `aria-label` is the name tested when
 * present) —
 * internal and, since B17 §9 #6, external ones; links with no name at all
 * (no text, no image alt, no `aria-label`; in-page `#` and `javascript:`
 * controls excluded); internal links that open a new tab. Raw HTML links of
 * crawled pages; not scored (Additional findings).
 */
const ITEMS = ["SUPP-01", "SUPP-02"];

const GENERIC = new Set([
  "read more",
  "click here",
  "learn more",
  "find out more",
  "more",
  "here",
  "click",
  "link",
  "this link",
  "more info",
  "details",
  "website",
  "visit website",
]);

/** Evidence rows kept per finding (one per page). */
const MAX_EVIDENCE = 20;

type Link = PageSnapshot["links"][number];

const anchorText = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** An http(s) link to another host. */
function isExternal(href: string, host: string): boolean {
  const url = parseUrl(href);
  return !!url && /^https?:$/.test(url.protocol) && url.host !== host;
}

/** No accessible name; in-page `#` targets and `javascript:` are UI controls. */
const unnamed = (l: Link, page: string) =>
  !l.ariaLabel?.trim() &&
  anchorText(l.text) === "" &&
  !/^javascript:/i.test(l.href) &&
  l.href.split("#")[0] !== page.split("#")[0];

function isInternal(href: string, host: string): boolean {
  const url = parseUrl(href);
  return !!url && /^https?:$/.test(url.protocol) && url.host === host;
}

const tag = (l: Link) =>
  `<a href="${l.href}"${l.target ? ` target="${l.target}"` : ""}>${l.text}</a>`;

export const suppLinksCheck: HandbookCheck = {
  id: "crawl.supp-links",
  itemIds: ITEMS,
  class: "CRAWL",
  requires: ["pages"],
  run(ctx) {
    const out = createResult(ITEMS);
    const { pages } = ctx.collected;
    if (pages.status !== "ok") return out.build();
    const host = originUrl(ctx.origin).host;
    const hits = (match: (l: Link, page: string) => boolean) =>
      pages.snapshots.flatMap((s) => {
        const bad = s.links.filter((l) => match(l, s.url));
        return bad.length > 0 ? [{ s, bad }] : [];
      });
    // The accessible name is the aria-label when there is one (field test 7:
    // aria-label="Learn More" names the link "Learn More").
    const generic = (l: Link) =>
      GENERIC.has(anchorText(l.ariaLabel?.trim() || l.text));

    const rules = [
      {
        itemId: "SUPP-01",
        hits: hits((l) => isInternal(l.href, host) && generic(l)),
        title:
          'Generic anchor text ("Read more", "Click here") on internal links',
        fix: 'Rewrite each anchor to name its target ("Read the pricing guide"), or give the link an aria-label that does.',
      },
      {
        itemId: "SUPP-01",
        hits: hits((l) => isExternal(l.href, host) && generic(l)),
        title:
          'Generic anchor text ("Website", "Click here") on external links',
        fix: 'Name the site or page the link opens ("Aveda\'s ingredient list"), or give the link an aria-label that does.',
      },
      {
        itemId: "SUPP-01",
        hits: hits(unnamed),
        title: "Links with no anchor text (no text, image alt or aria-label)",
        fix: "Give each link visible text, an alt on its only image, or an aria-label naming the target (icon links in the header, footer or social bar are the usual cause).",
      },
      {
        itemId: "SUPP-02",
        hits: hits(
          (l) =>
            isInternal(l.href, host) && l.target?.toLowerCase() === "_blank",
        ),
        title: 'Internal links open a new tab (target="_blank")',
        fix: 'Drop target="_blank" from internal links so they open in the same tab.',
      },
    ];
    for (const rule of rules) {
      if (rule.hits.length === 0) continue;
      out.finding({
        itemIds: [rule.itemId],
        severity: "S4",
        title: rule.title,
        detail: rule.hits
          .map(({ s, bad }) => `${s.url} — ${bad.map(tag).join(", ")}`)
          .join("\n"),
        fix: rule.fix,
        fixability: "FIXABLE",
        effort: "S",
        urls: rule.hits.map(({ s }) => s.url),
        evidenceRefs: rule.hits
          .slice(0, MAX_EVIDENCE)
          .map(({ s, bad }) =>
            out.evidence("rawHtml", s.url, bad.map(tag).join("\n"), s.rawKey),
          ),
      });
    }
    return out.build();
  },
};

/**
 * SUPP-27 (ADR-043, WO-B28-003; overrides the B18 skip on Ken's order): an
 * internal `<a rel~=nofollow>` to an indexable (200, not noindex), allowed
 * page — S2 when every internal link to it is nofollow, S3 when only some
 * are; an indexable page whose robots meta / X-Robots-Tag says nofollow, S3.
 * Account, cart and search routes are exempt (nofollow is fine there;
 * internal search is P3-23's), and so are targets whose canonical is another
 * URL (WO-B30-007). One finding per cause, targets listed.
 */
export const EXEMPT_ROUTE =
  /\/(login|log-in|signin|sign-in|signup|sign-up|register|account|my-account|cart|checkout|basket|search|wp-login\.php|wp-admin)(\/|\.|\?|$)|[?&](q|s|query)=/i;

const pageRobots = (s: PageSnapshot) =>
  `${s.head.robotsMeta ?? ""} ${s.xRobotsTag ?? ""}`;
const isOwnCanonical = (s: PageSnapshot) => {
  const canonical = s.head.canonical;
  return (
    !canonical ||
    [s.url, s.finalUrl].some(
      (own) => normalizeUrl(own) === normalizeUrl(canonical),
    )
  );
};
const hasNofollow = (rel: string | null) =>
  (rel ?? "").toLowerCase().split(/\s+/).includes("nofollow");

export const suppNofollowCheck: HandbookCheck = {
  id: "crawl.supp-nofollow",
  itemIds: ["SUPP-27"],
  class: "CRAWL",
  requires: ["pages", "robots"],
  run(ctx) {
    const out = createResult(["SUPP-27"]);
    const { pages, robots } = ctx.collected;
    if (pages.status !== "ok" || robots.status !== "ok") return out.build();
    const host = originUrl(ctx.origin).host;
    const allowed = (url: URL) => {
      const rules = robots.hosts.find((h) => h.host === url.host);
      return (
        !rules ||
        decide(url.host, rules.groups, "*", `${url.pathname}${url.search}`)
          .allowed
      );
    };
    const byUrl = new Map(pages.snapshots.map((s) => [normalizeUrl(s.url), s]));
    const verdicts = new Map<string, boolean>();
    const judged = (url: string) => {
      const known = verdicts.get(url);
      if (known !== undefined) return known;
      const verdict = judgeTarget(url);
      verdicts.set(url, verdict);
      return verdict;
    };
    const judgeTarget = (url: string) => {
      const u = parseUrl(url);
      const snap = byUrl.get(normalizeUrl(url));
      return (
        !!u &&
        !!snap &&
        snap.status === 200 &&
        // WO-B30-007: a variant whose canonical is another page (e.g.
        // `?_pos=` search tracking) is not the page a nofollow link hides.
        isOwnCanonical(snap) &&
        !/noindex|none/i.test(pageRobots(snap)) &&
        !EXEMPT_ROUTE.test(`${u.pathname}${u.search}`) &&
        allowed(u)
      );
    };

    type Target = { total: number; sources: { s: PageSnapshot; l: Link }[] };
    const targets = new Map<string, Target>();
    for (const s of pages.snapshots) {
      for (const l of s.links) {
        if (!isInternal(l.href, host)) continue;
        const key = normalizeUrl(l.href.split("#")[0] ?? l.href);
        if (key === normalizeUrl(s.url) || !judged(key)) continue;
        const t = targets.get(key) ?? { total: 0, sources: [] };
        t.total += 1;
        if (hasNofollow(l.rel)) t.sources.push({ s, l });
        targets.set(key, t);
      }
    }
    const flagged = [...targets].filter(([, t]) => t.sources.length > 0);
    const groups = [
      {
        severity: "S2" as const,
        severityReason: "no followed internal link reaches the page",
        rows: flagged.filter(([, t]) => t.sources.length === t.total),
        title: "Pages reached only through nofollow internal links",
      },
      {
        severity: "S3" as const,
        severityReason: undefined,
        rows: flagged.filter(([, t]) => t.sources.length < t.total),
        title: "Some internal links to a page are nofollow",
      },
    ];
    for (const g of groups) {
      if (g.rows.length === 0) continue;
      out.finding({
        itemIds: ["SUPP-27"],
        severity: g.severity,
        severityReason: g.severityReason,
        title: g.title,
        detail: g.rows
          .map(([url, t]) => {
            const from = [...new Set(t.sources.map(({ s }) => s.url))];
            return `${url} — ${t.sources.length} of ${t.total} internal links nofollow; from ${from.slice(0, 3).join(", ")}${from.length > 3 ? ` (+${from.length - 3})` : ""}`;
          })
          .join("\n"),
        fix: 'Remove rel="nofollow" from links to your own pages (keep it only on login, cart and account links): nofollow tells Google not to pass the link on, so the page looks less important or is not found at all.',
        fixability: "FIXABLE",
        effort: "S",
        // Linking pages (where the fix is made); targets stay in the detail.
        urls: [
          ...new Set(
            g.rows.flatMap(([, t]) => t.sources.map(({ s }) => s.url)),
          ),
        ],
        evidenceRefs: g.rows
          .slice(0, MAX_EVIDENCE)
          .flatMap(([, t]) =>
            t.sources
              .slice(0, 1)
              .map(({ s, l }) =>
                out.evidence(
                  "rawHtml",
                  s.url,
                  `<a href="${l.href}" rel="${l.rel}">${l.text}</a>`,
                  s.rawKey,
                ),
              ),
          ),
      });
    }

    const metaNofollow = pages.snapshots.filter((s) => {
      const u = parseUrl(s.url);
      return (
        !!u &&
        u.host === host &&
        judged(s.url) &&
        /nofollow/i.test(pageRobots(s))
      );
    });
    if (metaNofollow.length > 0) {
      out.finding({
        itemIds: ["SUPP-27"],
        severity: "S3",
        title:
          "Indexable pages tell search engines not to follow any of their links",
        detail: metaNofollow
          .map((s) => `${s.url} — robots "${pageRobots(s).trim()}"`)
          .join("\n"),
        fix: 'Drop "nofollow" from the page\'s robots meta tag (or X-Robots-Tag header): "index, follow" is the default, so the tag can usually go.',
        fixability: "FIXABLE",
        effort: "S",
        urls: metaNofollow.map((s) => s.url),
        evidenceRefs: metaNofollow
          .slice(0, MAX_EVIDENCE)
          .map((s) =>
            out.evidence(
              "rawHtml",
              s.url,
              `robots meta "${s.head.robotsMeta ?? ""}"; X-Robots-Tag "${s.xRobotsTag ?? ""}"`,
              s.rawKey,
            ),
          ),
      });
    }
    if (flagged.length === 0 && metaNofollow.length === 0) {
      out.pass(
        "SUPP-27",
        `${targets.size} indexable internal link target(s), none linked with nofollow; no indexable page with a nofollow robots rule`,
        [
          out.evidence(
            "url",
            ctx.origin,
            `${pages.snapshots.length} read page(s); ${targets.size} internal link target(s) checked for rel="nofollow"`,
          ),
        ],
      );
    }
    return out.build();
  },
};
