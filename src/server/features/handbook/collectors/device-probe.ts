import { sort } from "remeda";
import type {
  CollectedData,
  CollectorContext,
  SafeFetchResult,
  VariantsData,
} from "@/server/features/handbook/contracts/collectors";
import { extractHtmlFacts } from "@/server/features/handbook/engine/html-facts";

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

/** One fetch; a failure is logged and read as no answer. */
async function fetchOrNull(
  ctx: CollectorContext,
  url: string,
  userAgent?: string,
): Promise<SafeFetchResult | null> {
  try {
    return await ctx.fetch(url, userAgent ? { userAgent } : undefined);
  } catch (error) {
    ctx.log("handbook.device_probe.failed", { url, error: String(error) });
    return null;
  }
}

const varyOf = (h: ReadonlyArray<readonly [string, string]> | undefined) =>
  h?.find(([k]) => k.toLowerCase() === "vary")?.[1] ?? null;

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
export async function deviceProbe(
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
    const desktop = await fetchOrNull(ctx, probeUrl("d"));
    const mobile = await fetchOrNull(ctx, probeUrl("m"), SMARTPHONE_UA);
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
