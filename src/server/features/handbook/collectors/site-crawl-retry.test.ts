import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CollectorContext } from "@/server/features/handbook/contracts/collectors";
import { SafeFetchBlockedError } from "@/server/features/handbook/engine/safe-fetch";
import { createCrawlCollectors } from "./site-crawl";

const ORIGIN = "https://example.com";
const BODY = `<html><body><h1>x</h1>${[
  "drop",
  "vanish",
  "busy",
  "gone",
  "refused",
  "checked",
]
  .map((p) => `<a href="/${p}">${p}</a>`)
  .join("")}</body></html>`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

it("asks a page again once after no answer, a 503 or a bot check, never after our own refusal", async () => {
  const asked = new Map<string, number>();
  const ctx: CollectorContext = {
    runId: "r",
    origin: ORIGIN,
    log: () => {},
    storeBody: async () => "k",
    fetchOffsite: () => Promise.reject(new Error("unused")),
    fetch: async (url) => {
      const path = new URL(url).pathname;
      const n = (asked.get(path) ?? 0) + 1;
      asked.set(path, n);
      if (path === "/refused") throw new SafeFetchBlockedError(url, "scope");
      if (path === "/drop" && n === 1) throw new Error("connection lost");
      if (path === "/vanish" && n === 2) throw new Error("connection lost");
      const down =
        ["/gone", "/checked", "/vanish"].includes(path) ||
        (path === "/busy" && n === 1);
      return {
        url,
        finalUrl: url,
        status: down ? 503 : 200,
        headers: [["content-type", "text/html"]],
        body:
          path === "/checked"
            ? "<html><head><title>Just a moment...</title></head></html>"
            : BODY,
        truncated: false,
        redirectChain: [],
        timingMs: 1,
      };
    },
  };
  const { pages } = createCrawlCollectors({ followLinks: true, maxPages: 10 });
  const state = { done: false };
  const run = pages.collect(ctx, {}).finally(() => {
    state.done = true;
  });
  while (!state.done) {
    await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(500);
  }
  const out = await run;
  if (out.status !== "ok") throw new Error("pages unavailable");
  const status = new Map(
    out.snapshots.map((s) => [new URL(s.url).pathname, s.status]),
  );
  expect(status.get("/drop")).toBe(200);
  expect(status.get("/busy")).toBe(200);
  expect(status.get("/gone")).toBe(503);
  // Its first answer stands when the second try gets none.
  expect(status.get("/vanish")).toBe(503);
  expect(Object.fromEntries(asked)).toEqual({
    "/": 1,
    "/drop": 2,
    "/vanish": 2,
    "/busy": 2,
    "/gone": 2,
    "/refused": 1,
    "/checked": 2,
  });
});
