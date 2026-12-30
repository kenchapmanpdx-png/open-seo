import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOT_USER_AGENTS,
  type BotFetchData,
  type CollectedData,
  type CollectorContext,
} from "@/server/features/handbook/contracts/collectors";
import { AI_BOT_TOKENS } from "./ai-bot-tokens";
import { botFetchCollector } from "./bot-fetch";

// WebCrypto answers on real time while the pacing runs on fake timers; hashing
// in place keeps the two in step.
vi.mock("@/server/lib/audit/ids", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  sha256Hex: async (text: string) =>
    createHash("sha256").update(text).digest("hex"),
}));

const ORIGIN = "http://example.test";
const href = (path: string) => new URL(path, ORIGIN).href;

type Call = { url: string; bot: string; at: number };

const botOf = (userAgent: string | undefined) =>
  Object.entries(BOT_USER_AGENTS).find(([, ua]) => ua === userAgent)?.[0] ??
  "browser";

/** Site whose `blocks(bot, url)` answers 403; everything else a full page. */
function site(blocks: (bot: string, url: string) => boolean) {
  const calls: Call[] = [];
  const log = vi.fn();
  const ctx: CollectorContext = {
    runId: "r1",
    origin: ORIGIN,
    fetch: async (url, init) => {
      const bot = botOf(init?.userAgent);
      calls.push({ url, bot, at: Date.now() });
      const status = blocks(bot, url) ? 403 : 200;
      return {
        url,
        finalUrl: url,
        status,
        headers: [],
        body: `<html><body><p>${url} ${"word ".repeat(80)}</p></body></html>`,
        truncated: false,
        redirectChain: [],
        timingMs: 1,
      };
    },
    fetchOffsite: () => Promise.reject(new Error("unused")),
    storeBody: async (kind, url) => `${kind}:${url}`,
    log,
  };
  return { ctx, calls, log };
}

/** One template; its first page is home, the only probe URL besides it. */
function templates(paths: string[]): Partial<CollectedData> {
  return {
    templates: {
      status: "ok",
      templates: [
        {
          key: "t",
          urlPattern: "/*",
          skeletonHash: "h",
          urls: paths.map(href),
          samples: [{ url: href("/"), rank: 1, reason: "first" }],
        },
      ],
    },
  };
}

async function collect(
  ctx: CollectorContext,
  collected: Partial<CollectedData>,
) {
  const state = { done: false };
  const run = botFetchCollector.collect(ctx, collected).finally(() => {
    state.done = true;
  });
  // Pacing waits on fake timers; let real I/O (sha256) settle in between.
  while (!state.done) {
    await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(300);
  }
  const result = await run;
  if (result.status !== "ok") throw new Error("collector unavailable");
  return result;
}

const count = (fetches: BotFetchData["fetches"], bot: string) =>
  fetches.filter((f) => f.bot === bot).length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("botFetch escalation", () => {
  it("works several at a time and stops at its time limit on a large, slow site", async () => {
    const { ctx, calls, log } = site(
      (bot, url) => bot === "GPTBot" && url === href("/"),
    );
    let open = 0;
    let most = 0;
    const slow: CollectorContext = {
      ...ctx,
      fetch: async (url, init) => {
        open += 1;
        most = Math.max(most, open);
        const res = await ctx.fetch(url, init);
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        open -= 1;
        return res;
      },
    };
    const paths = ["/", ...Array.from({ length: 299 }, (_, i) => `/p${i}`)];
    const { timeLimit } = await collect(slow, templates(paths));
    const last = calls.at(-1)?.at ?? 0;
    // Its workflow step has 30 minutes.
    expect(last - calls[0].at).toBeLessThan(25 * 60_000);
    // One at a time would allow about 240 fetches in 20 minutes.
    expect(calls.length).toBeGreaterThan(800);
    expect(most).toBe(4);
    expect(timeLimit?.planned).toBeGreaterThan(timeLimit?.made ?? Infinity);
    expect(log).toHaveBeenCalledWith(
      "handbook.botfetch.time_limit",
      expect.anything(),
    );
  });

  it("finishes the largest plan, so a page refused once reads as intermittent", async () => {
    const paths = ["/", ...Array.from({ length: 260 }, (_, i) => `/p${i}`)];
    const seen = new Map<string, number>();
    const { ctx } = site((bot, url) => {
      if (bot === "GPTBot") return true;
      const n = (seen.get(`${bot} ${url}`) ?? 0) + 1;
      seen.set(`${bot} ${url}`, n);
      return bot === "Googlebot" && url === href("/p190") && n === 1;
    });
    const { fetches, timeLimit } = await collect(ctx, templates(paths));
    expect(
      fetches
        .filter((f) => f.bot === "Googlebot" && f.url === href("/p190"))
        .map((f) => f.status),
    ).toEqual([403, 200]);
    expect(count(fetches, "Googlebot")).toBe(400);
    expect(timeLimit).toBeUndefined();
  });

  it("judges a bot's answers in the order they were asked, however slow one is", async () => {
    const { ctx } = site(
      (bot, url) =>
        bot === "GPTBot" ||
        (bot === "Googlebot" && ![href("/"), href("/p1")].includes(url)),
    );
    const slow: CollectorContext = {
      ...ctx,
      fetch: async (url, init) => {
        const late =
          botOf(init?.userAgent) === "Googlebot" && url === href("/p1");
        await new Promise((resolve) =>
          setTimeout(resolve, late ? 12_000 : 200),
        );
        return ctx.fetch(url, init);
      },
    };
    const paths = ["/", ...Array.from({ length: 14 }, (_, i) => `/p${i + 1}`)];
    const { fetches } = await collect(slow, templates(paths));
    expect(
      fetches.filter((f) => f.bot === "Googlebot").map((f) => f.status),
    ).toEqual([200, 200, 403, 403, 403, 403, 403]);
  });

  it("does not escalate when every bot gets the browser page", async () => {
    const { ctx, calls } = site(() => false);
    await collect(ctx, templates(["/", "/a", "/b"]));
    expect(calls).toHaveLength(
      Object.keys(BOT_USER_AGENTS).length + 1 + AI_BOT_TOKENS.length,
    );
  });

  it("fetches every page twice per bot once a probe is blocked", async () => {
    const { ctx } = site(
      (bot, url) => bot === "PerplexityBot" && url === href("/"),
    );
    const { fetches } = await collect(ctx, templates(["/", "/a", "/b", "/c"]));
    for (const bot of [
      "Googlebot",
      "Bingbot",
      "OAI-SearchBot",
      "PerplexityBot",
      "ClaudeBot",
    ]) {
      expect(count(fetches, bot)).toBe(8);
      expect(
        fetches.filter((f) => f.bot === bot && f.round === 2),
      ).toHaveLength(4);
    }
    expect(count(fetches, "GPTBot")).toBe(1);
    expect(count(fetches, "browser")).toBe(4);
  });

  it("stops a UA after 5 blocks in a row and spaces requests ≥ 300 ms", async () => {
    const { ctx, calls, log } = site((bot) => bot === "ClaudeBot");
    const paths = ["/", ...Array.from({ length: 9 }, (_, i) => `/p${i}`)];
    const { fetches } = await collect(ctx, templates(paths));
    // 1 probe fetch + 5 escalated blocks, then no more ClaudeBot requests.
    expect(count(fetches, "ClaudeBot")).toBe(6);
    expect(log).toHaveBeenCalledWith(
      "handbook.botfetch.ua_stopped",
      expect.objectContaining({ bot: "ClaudeBot", capped: true }),
    );
    // Policy map + escalation share the pacer.
    const escalated = calls.slice(Object.keys(BOT_USER_AGENTS).length + 1);
    const gaps = escalated
      .slice(1)
      .map((c, i) => c.at - (escalated[i]?.at ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(300);
  });

  // WO-B23-006: aweandorder's policy-map burst drew Cloudflare 429s that were read as per-bot blocks.
  it("fetches a policy-map token again after a 429 and keeps the second answer", async () => {
    const { ctx } = site(() => false);
    const fetch = ctx.fetch;
    const tries = new Map<string, number>();
    // Tokens the probe never sends, so every call for them is a policy-map call.
    const probeUas = new Set<string>(Object.values(BOT_USER_AGENTS));
    const mapOnly = AI_BOT_TOKENS.filter((t) => !probeUas.has(t.userAgent));
    const [once, always] = mapOnly.map((t) => t.userAgent);
    ctx.fetch = async (url, init) => {
      const res = await fetch(url, init);
      const ua = init?.userAgent ?? "";
      const n = (tries.get(ua) ?? 0) + 1;
      tries.set(ua, n);
      const throttled = ua === always || (ua === once && n === 1);
      return throttled ? { ...res, status: 429 } : res;
    };
    const { policyMap } = await collect(ctx, templates(["/"]));
    const [first, second] = mapOnly.map(
      (t) => policyMap?.find((r) => r.token === t.token)?.status,
    );
    expect([first, second]).toEqual([200, 429]);
  });

  it("stops the whole pass on HTTP 429", async () => {
    const { ctx, log } = site(() => false);
    const fetch = ctx.fetch;
    ctx.fetch = async (url, init) => {
      const res = await fetch(url, init);
      const bot = botOf(init?.userAgent);
      if (bot === "GPTBot") return { ...res, status: 403 };
      return url === href("/a") ? { ...res, status: 429 } : res;
    };
    const { fetches } = await collect(ctx, templates(["/", "/a", "/b"]));
    expect(fetches.some((f) => f.url === href("/b"))).toBe(false);
    expect(log).toHaveBeenCalledWith(
      "handbook.botfetch.rate_limited",
      expect.objectContaining({ capped: true }),
    );
  });
});
