import type { HandbookCheck } from "@/server/features/handbook/contracts/check";
import type { VariantsData } from "@/server/features/handbook/contracts/collectors";
import {
  probeSectionOf,
  sectionOf,
} from "@/server/features/handbook/engine/url-section";
import { createResult, pathOf } from "./support";

/**
 * CRAWL (handbook §10 Soft 404s): an unknown URL returns a real 404/410, not
 * a 200 or a redirect to the homepage (P3-10), and the 404 body is its own
 * template rather than a live page served with a 404 status (P3-11).
 * WO-B30-003: one more unknown path under each section of ≥ 2 crawled pages
 * (≤ 10); a soft answer there is S1, or S3 when every crawled page of the
 * section is noindex. P3-11 reads the root probe only.
 */
const ITEMS = ["P3-10", "P3-11"];

type Probe = VariantsData["probes"][number];

type LiveHit = {
  p: Probe;
  why: string;
  /** Live page (canonical) the 404 body duplicates, when known. */
  twin: string | null;
};

const describe = (p: Probe) =>
  [
    ...p.redirectChain.map((hop) => `${hop.status} ${hop.url}`),
    `${p.status} ${p.finalUrl} · title ${JSON.stringify(p.title)} · ${p.words} words`,
  ].join("\n→ ");

export const notFoundCheck: HandbookCheck = {
  id: "crawl.not-found",
  itemIds: ITEMS,
  class: "CRAWL",
  requires: ["variants", "pages"],
  run(ctx) {
    const out = createResult(ITEMS);
    const { variants, pages } = ctx.collected;
    if (variants.status !== "ok" || pages.status !== "ok") return out.build();
    const all = variants.probes.filter((p) => p.kind === "unknown-path");
    const probes = all.filter((p) => !probeSectionOf(p.url));
    if (probes.length === 0) {
      for (const id of ITEMS) out.na(id, "unknown-path probe not fetched");
      return out.build();
    }
    const ref = (p: Probe) => out.evidence("status", p.url, describe(p));
    const answer = (p: Probe) =>
      p.redirectChain.length > 0
        ? `${p.url} — redirects to ${p.finalUrl} (${p.status})`
        : `${p.url} — answers ${p.status}`;

    // A section whose every crawled page is noindex: S3 (apexhm /funnels/).
    const noindexOnly = (section: string) => {
      const inSection = pages.snapshots.filter(
        (s) => s.status === 200 && sectionOf(s.url) === section,
      );
      return (
        inSection.length > 0 &&
        inSection.every((s) =>
          /noindex|\bnone\b/i.test(
            `${s.head.robotsMeta ?? ""} ${s.xRobotsTag ?? ""}`,
          ),
        )
      );
    };
    const soft = all
      .filter((p) => p.status !== 404 && p.status !== 410)
      .map((p) => {
        const section = probeSectionOf(p.url);
        return {
          p,
          section,
          line: section ? `/${section}/ — ${answer(p)}` : answer(p),
          minor: section !== null && noindexOnly(section),
        };
      });
    const fix =
      "Return HTTP 404 (or 410) for unknown paths, including the SPA catch-all route; do not redirect them to the homepage.";
    for (const minor of [false, true]) {
      const group = soft.filter((x) => x.minor === minor);
      if (group.length === 0) continue;
      out.finding({
        itemIds: ["P3-10"],
        severity: minor ? "S3" : "S1",
        ...(minor
          ? {
              severityReason:
                "every crawled page of the section is noindex (WO-B30-003)",
            }
          : {}),
        title: minor
          ? "Unknown URLs in a noindex section do not return 404"
          : "Unknown URLs do not return 404 (soft 404)",
        detail: group.map((x) => x.line).join("\n"),
        fix,
        fixability: "FIXABLE",
        effort: "S",
        urls: group.map((x) => x.p.url),
        evidenceRefs: group.map((x) => ref(x.p)),
      });
    }
    if (soft.length === 0) {
      const sections = all.length - probes.length;
      out.pass(
        "P3-10",
        `${probes.length} unknown path(s) → ${probes.map((p) => p.status).join(", ")}${
          sections
            ? `; ${sections} section probe(s) → ${all
                .filter((p) => probeSectionOf(p.url))
                .map((p) => p.status)
                .join(", ")}`
            : ""
        }`,
        all.map(ref),
      );
    }

    const real = probes.filter((p) => p.status === 404 || p.status === 410);
    if (real.length === 0) {
      out.na("P3-11", "no unknown path returned 404");
      return out.build();
    }
    const home = pages.snapshots.find(
      (s) => pathOf(s.url) === "/" && s.status === 200,
    );
    // The site's bare brand: the majority `og:site_name`, and the segments of
    // a home title that has a separator ("Brand | Tagline").
    const siteNames = new Map<string, number>();
    for (const s of pages.snapshots) {
      const name = s.head.og.site_name?.trim().toLowerCase();
      if (name) siteNames.set(name, (siteNames.get(name) ?? 0) + 1);
    }
    const siteName = [...siteNames].reduce(
      (best, cur) => (cur[1] > best[1] ? cur : best),
      ["", 0],
    )[0];
    const homeSegments = (home?.head.title ?? "")
      .split(/\s[|·•–—-]\s/)
      .map((t) => t.trim().toLowerCase());
    const brands = new Set(
      [siteName, ...(homeSegments.length > 1 ? homeSegments : [])].filter(
        Boolean,
      ),
    );
    const liveByTitle = new Map(
      pages.snapshots
        .filter((s) => s.status === 200 && s.head.title)
        .map((s) => [s.head.title?.trim(), s]),
    );
    const livePage = real.flatMap((p): LiveHit[] => {
      // The probe has no canonical field (contracts 1.2.0): cite the live
      // page with the same title and its canonical instead (ryan F16).
      const title = p.title?.trim();
      const twin = title ? liveByTitle.get(title) : undefined;
      // WO-B25-003: a bare-brand title is shared by the 404 template and any
      // page without its own title (Squarespace `/cart`); it is a twin only
      // when the word counts agree too (±10 %).
      const bareBrand = title && brands.has(title.toLowerCase());
      if (
        twin &&
        (!bareBrand || Math.abs(p.words - twin.wordsRaw) <= twin.wordsRaw * 0.1)
      ) {
        const canonical = twin.head.canonical ?? twin.url;
        return [
          {
            p,
            why: `title "${p.title}" matches the live page ${twin.url} (canonical ${canonical})`,
            twin: canonical,
          },
        ];
      }
      if (
        home &&
        home.wordsRaw > 0 &&
        Math.abs(p.words - home.wordsRaw) <= home.wordsRaw * 0.1
      )
        return [
          {
            p,
            why: `${p.words} words vs home ${home.wordsRaw} (±10%: live page body)`,
            twin: null,
          },
        ];
      return [];
    });
    if (livePage.length > 0) {
      out.finding({
        itemIds: ["P3-11"],
        severity: "S3",
        title: "404 response serves a live page body",
        detail: livePage.map(({ p, why }) => `${p.url} — ${why}`).join("\n"),
        fix: "Serve a dedicated 404 template (own title, short body with links to key hubs) with the 404 status.",
        fixability: "FIXABLE",
        effort: "S",
        urls: [
          ...new Set(
            livePage.flatMap((x) => (x.twin ? [x.p.url, x.twin] : [x.p.url])),
          ),
        ],
        evidenceRefs: livePage.map(({ p }) => ref(p)),
      });
    } else {
      out.pass(
        "P3-11",
        `404 body has its own title (${real.map((p) => JSON.stringify(p.title)).join(", ")})`,
        real.map(ref),
      );
    }
    return out.build();
  },
};
