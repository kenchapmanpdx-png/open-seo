import { sha256Hex } from "@/server/lib/audit/ids";
import { extractHtmlFacts } from "@/server/features/handbook/engine/html-facts";
import {
  detectInterstitial,
  interstitialReason,
  smallBodyHashTracker,
} from "@/server/features/handbook/engine/interstitial";
import {
  BOT_PARITY_BOTS,
  BOT_PARITY_GAP_MS,
  BOT_PARITY_MAX_MS,
  BOT_PARITY_STOP_AFTER,
  botParityPlan,
  botParityTrigger,
} from "@/server/features/handbook/engine/escalations";
import {
  BOT_USER_AGENTS,
  type BotFetchData,
  type BotName,
  type Collector,
  type CollectorContext,
  type CollectedData,
} from "@/server/features/handbook/contracts/collectors";
import { decide } from "@/server/features/handbook/engine/robots";
import {
  retryAfterMs,
  sleep,
  withRetry,
} from "@/server/features/handbook/engine/transient-retry";
import { AI_BOT_TOKENS } from "./ai-bot-tokens";
import { tryFetch } from "./fetch-collectors";
import { createLimiter } from "./limiter";
import { pool } from "./probe";

/**
 * Bot parity (handbook §0 P9, §18; FULL-READ §4 row 1, ADR-021). Probe:
 * home + the first sample of every template (8 URLs) as the browser and
 * every `BOT_USER_AGENTS` UA. When that probe shows a block (403/429/503 or
 * an interstitial) or a bot body that differs from the browser's, the
 * collector escalates: every page (≤ 200, stratified by template) × the 5
 * search / AI bots × 2 rounds, plus plain-HTTP on 10 URLs, one request per
 * 300 ms, and a UA stops after 5 blocked fetches in a row; any HTTP 429
 * stops the whole pass (the site throttles us, not a bot). Runs at every
 * depth: the trigger, not the depth, decides (the collector has no depth).
 */
type Fetch = BotFetchData["fetches"][number];
type Agent = Fetch["bot"];

const PROBE_URLS = 8;
const PROBE_WORKERS = 4;
/** Body excerpt kept as evidence for a blocked fetch (WO-B9-008). */
const EXCERPT_CHARS = 400;

const isBotName = (key: string): key is BotName => key in BOT_USER_AGENTS;
const ALL_BOTS = Object.keys(BOT_USER_AGENTS).filter(isBotName);

const bytesOf = (text: string) => new TextEncoder().encode(text);

/** Home, then the first sample of every template — capped at `max`. */
function probeUrls(
  ctx: CollectorContext,
  collected: Partial<CollectedData>,
  max: number,
) {
  const urls = new Set([new URL("/", ctx.origin).href]);
  const templates =
    collected.templates?.status === "ok" ? collected.templates.templates : [];
  for (const t of templates) {
    const first = t.samples[0]?.url;
    if (first) urls.add(first);
  }
  return [...urls].slice(0, max);
}

/**
 * One fetch as `bot`. Plain-HTTP probes do not follow redirects: the
 * question is what `http://` itself answers (a redirect or a challenge).
 */
async function fetchAs(
  ctx: CollectorContext,
  url: string,
  bot: Agent,
  round: 1 | 2,
): Promise<Fetch | null> {
  const plainHttp = url.startsWith("http:") && ctx.origin.startsWith("https:");
  const res = await tryFetch(ctx, url, {
    ...(bot === "browser" ? {} : { userAgent: BOT_USER_AGENTS[bot] }),
    ...(plainHttp ? { maxRedirects: 0 } : {}),
  });
  if (!res) return null;
  const statusBlocked = [403, 429, 503].includes(res.status);
  const redirect = res.status >= 300 && res.status < 400;
  const hit =
    statusBlocked || redirect
      ? null
      : detectInterstitial(res.body, res.headers, res.finalUrl);
  const blocked = hit
    ? interstitialReason(hit)
    : statusBlocked
      ? `HTTP ${res.status}`
      : null;
  if (hit)
    ctx.log("handbook.botfetch.interstitial", {
      url,
      bot,
      round,
      status: res.status,
      reason: blocked,
    });
  return {
    url,
    bot,
    status: res.status,
    finalUrl: res.finalUrl,
    bytes: bytesOf(res.body).byteLength,
    words: extractHtmlFacts(res.body, res.finalUrl).words,
    bodySha256: await sha256Hex(res.body),
    blockedReason: blocked,
    ...(round === 2 ? { round } : {}),
    ...(blocked ? { excerpt: res.body.slice(0, EXCERPT_CHARS) } : {}),
  };
}

/** One start per `gapMs`; callers waiting at the same time get slots in turn. */
function createPacer(gapMs: number) {
  let next = 0;
  return async () => {
    const slot = Math.max(Date.now(), next);
    next = slot + gapMs;
    await sleep(slot - Date.now());
  };
}

/** URLs where a bot's 200 body hash differs from the browser's. */
function hashSuspects(fetches: readonly Fetch[]): string[] {
  const browser = new Map(
    fetches
      .filter((f) => f.bot === "browser" && f.status === 200)
      .map((f) => [f.url, f.bodySha256]),
  );
  const urls = fetches.filter(
    (f) =>
      f.bot !== "browser" &&
      f.status === 200 &&
      !f.blockedReason &&
      browser.has(f.url) &&
      browser.get(f.url) !== f.bodySha256,
  );
  return [...new Set(urls.map((f) => f.url))];
}

/**
 * The escalated pass. Round 1 skips (bot, URL) pairs the probe already
 * fetched, so each bot ends with 2 fetches per planned URL; the browser is
 * fetched once per URL as the parity reference. PROBE_WORKERS fetches in
 * flight, one per bot, still one start per 300 ms. The stop rule and the
 * check read a bot's fetches in request order, so a bot's next fetch waits
 * for its last answer and the result is returned in plan order. Past
 * BOT_PARITY_MAX_MS no new fetch starts.
 */
async function escalate(
  ctx: CollectorContext,
  collected: Partial<CollectedData>,
  probe: readonly Fetch[],
  pace: () => Promise<void>,
): Promise<{ fetches: Fetch[]; planned: number; timedOut: boolean }> {
  const plan = botParityPlan(collected);
  const done = new Set(probe.map((f) => `${f.bot} ${f.url}`));
  const streak = new Map<Agent, number>();
  const stopped = new Set<Agent>();
  const deadline = Date.now() + BOT_PARITY_MAX_MS;
  const over = (bot: Agent) =>
    stopped.has("browser") ||
    stopped.has(bot) ||
    stopped.size === BOT_PARITY_BOTS.length ||
    Date.now() >= deadline;
  const get = async (url: string, bot: Agent, round: 1 | 2) => {
    if (over(bot)) return null;
    await pace();
    if (over(bot)) return null;
    const f = await fetchAs(ctx, url, bot, round);
    if (f) judge(f, bot, url, round);
    return f;
  };
  const judge = (f: Fetch, bot: Agent, url: string, round: 1 | 2) => {
    // 429 to any UA = the site throttles this pass, not one bot: stop all.
    if (f.status === 429) {
      stopped.add("browser");
      ctx.log("handbook.botfetch.rate_limited", {
        bot,
        url,
        round,
        capped: true,
      });
      return;
    }
    if (bot === "browser") return;
    const n = f.blockedReason ? (streak.get(bot) ?? 0) + 1 : 0;
    streak.set(bot, n);
    if (n < BOT_PARITY_STOP_AFTER || stopped.has(bot)) return;
    stopped.add(bot);
    ctx.log("handbook.botfetch.ua_stopped", { bot, url, round, capped: true });
  };
  const urls = [...plan.urls, ...plan.httpUrls];
  const jobs = ([1, 2] as const).flatMap((round) =>
    urls.flatMap((url) =>
      (round === 1
        ? (["browser", ...BOT_PARITY_BOTS] as const)
        : BOT_PARITY_BOTS
      )
        .filter((bot) => round === 2 || !done.has(`${bot} ${url}`))
        .map((bot) => ({ url, bot, round })),
    ),
  );
  const out: (Fetch | null)[] = jobs.map(() => null);
  const slot = createLimiter(PROBE_WORKERS);
  await Promise.all(
    [...new Set(jobs.map((j) => j.bot))].map(async (bot) => {
      for (const [i, j] of jobs.entries())
        if (j.bot === bot)
          out[i] = await slot(() => get(j.url, j.bot, j.round));
    }),
  );
  const fetches = out.filter((f) => f !== null);
  const timedOut = Date.now() >= deadline;
  if (timedOut)
    ctx.log("handbook.botfetch.time_limit", { fetched: fetches.length });
  return { fetches, planned: jobs.length, timedOut };
}

/**
 * AI-bot policy map (FULL-READ §3.9, WO-B9-028): home fetched once per
 * crawler token (≥ 300 ms apart) next to robots.txt's verdict for `/`
 * on the origin host; no robots.txt (HTTP 200) = allowed.
 */
async function collectPolicyMap(
  ctx: CollectorContext,
  collected: Partial<CollectedData>,
  pace: () => Promise<void>,
): Promise<NonNullable<BotFetchData["policyMap"]>> {
  const home = new URL("/", ctx.origin);
  const file =
    collected.robots?.status === "ok"
      ? collected.robots.hosts.find(
          (h) => h.host === home.host && h.status === 200,
        )
      : undefined;
  const rows: NonNullable<BotFetchData["policyMap"]>[number][] = [];
  // Still 429 after a retry = the site throttles the whole pass: later
  // tokens are not waited on again (bounds the map at one Retry-After).
  let throttled = false;
  for (const { token, userAgent } of AI_BOT_TOKENS) {
    await pace();
    // WO-B23-006: a 429 from this burst is rate limiting, not a per-bot
    // policy: wait (Retry-After, capped) and ask that token once more.
    const res = await withRetry(() => tryFetch(ctx, home.href, { userAgent }), {
      tries: throttled ? 1 : 2,
      retryable: (r) => r?.status === 429,
      wait: (_next, last) => {
        ctx.log("handbook.botfetch.policy_throttled", { token });
        return sleep(last ? retryAfterMs(last) : 0);
      },
    });
    if (!res) continue;
    if (res.status === 429) throttled = true;
    const hit =
      res.status === 200
        ? detectInterstitial(res.body, res.headers, res.finalUrl)
        : null;
    rows.push({
      token,
      robotsAllowed: file
        ? // robots path: the policy map asks about the home page only.
          decide(home.host, file.groups, token, "/").allowed
        : true,
      status: res.status,
      blockedReason: hit ? interstitialReason(hit) : null,
    });
  }
  return rows;
}

export const botFetchCollector: Collector<"botFetch"> = {
  key: "botFetch",
  dependsOn: ["templates"],
  async collect(ctx, collected) {
    const agents: Agent[] = ["browser", ...ALL_BOTS];
    // WO-B20-005: 4 probe fetches in flight (safeFetch keeps 300 ms per
    // host between starts); results stay in URL × agent order.
    const pairs = probeUrls(ctx, collected, PROBE_URLS).flatMap((url) =>
      agents.map((bot) => [url, bot] as const),
    );
    const probe: Fetch[] = (
      await pool(pairs, PROBE_WORKERS, ([url, bot]) =>
        fetchAs(ctx, url, bot, 1),
      )
    ).filter((f): f is Fetch => f !== null);
    if (probe.length === 0)
      return { status: "unavailable", reason: "no response" };
    // A second browser fetch tells a dynamic page from a bot-specific body.
    for (const url of hashSuspects(probe)) {
      const again = await fetchAs(ctx, url, "browser", 2);
      if (again) probe.push(again);
    }
    // One pacer: policy map + escalation never exceed 1 request / 300 ms.
    const pace = createPacer(BOT_PARITY_GAP_MS);
    const policyMap = await collectPolicyMap(ctx, collected, pace);
    const marked = markRepeatedSmallBodies(probe);
    const because = botParityTrigger(marked);
    if (!because) return { status: "ok", fetches: marked, policyMap };
    ctx.log("handbook.botfetch.escalate", { because });
    const { fetches, planned, timedOut } = await escalate(
      ctx,
      collected,
      marked,
      pace,
    );
    return {
      status: "ok",
      fetches: markRepeatedSmallBodies([...marked, ...fetches]),
      policyMap,
      ...(timedOut ? { timeLimit: { planned, made: fetches.length } } : {}),
    };
  },
};

/**
 * Hash rule (ADR-021): a bot UA that gets the same small body on ≥ 3 URLs is
 * being served one interstitial — unless the browser gets that same body on
 * the URL too (a tiny SPA shell is the page itself, not a challenge).
 */
function markRepeatedSmallBodies(fetches: readonly Fetch[]): Fetch[] {
  const browserHash = new Map(
    fetches
      .filter((f) => f.bot === "browser")
      .map((f) => [f.url, f.bodySha256]),
  );
  const repeatedByBot = new Map<string, Set<string>>();
  for (const bot of new Set(fetches.map((f) => f.bot))) {
    if (bot === "browser") continue;
    const tracker = smallBodyHashTracker();
    for (const f of fetches)
      if (f.bot === bot && f.status === 200)
        tracker.add(f.url, f.bytes, f.bodySha256);
    repeatedByBot.set(bot, tracker.repeated());
  }
  return fetches.map((f) =>
    !f.blockedReason &&
    repeatedByBot.get(f.bot)?.has(f.bodySha256) &&
    browserHash.get(f.url) !== f.bodySha256
      ? {
          ...f,
          blockedReason: interstitialReason({ vendor: null, rule: "hash" }),
        }
      : f,
  );
}
