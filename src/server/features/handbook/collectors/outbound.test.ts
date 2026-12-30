import { sort } from "remeda";
import { describe, expect, it, vi } from "vitest";
import type {
  CollectorContext,
  PageSnapshot,
  SafeFetch,
} from "@/server/features/handbook/contracts/collectors";
import { snapshot } from "@/server/features/handbook/checks/check-test-fixtures";
import { outboundCollector } from "./outbound";

const calls: string[] = [];
/** `https://down-<status>.test/` throws (no answer) until this time. */
let downUntil = Infinity;
/** `https://<status-for-HEAD>-<status-for-GET>.test/` answers by method. */
const fetchOffsite: SafeFetch = async (url, init) => {
  const [head, get] = new URL(url).hostname.split(".")[0].split("-");
  if (head === "down" && !(downUntil < Date.now()))
    throw new Error("ETIMEDOUT");
  if (head === "gone" || head === "flaky")
    throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
  if (head === "slow")
    throw new DOMException("The operation timed out.", "TimeoutError");
  if (head === "closed")
    throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
  calls.push(
    `${init?.method} ${url} ${init?.userAgent?.includes("Googlebot") ? "bot" : "browser"}`,
  );
  return {
    url,
    finalUrl: url,
    status: Number(init?.method === "HEAD" ? head : get),
    headers: [],
    body: "",
    truncated: false,
    redirectChain: [],
    timingMs: 1,
  };
};

const ctx: CollectorContext = {
  runId: "r1",
  origin: "https://example.com",
  fetch: () => Promise.reject(new Error("unused")),
  fetchOffsite,
  storeBody: async (kind, url) => `${kind}:${url}`,
  log: () => {},
};

const collect = async (snapshots: PageSnapshot[]) => {
  const result = await outboundCollector.collect(ctx, {
    pages: { status: "ok", snapshots },
  });
  if (result.status !== "ok") throw new Error(result.reason);
  return result.links;
};

describe("outbound collector", () => {
  it("probes up to 500 unique links, most-linked first", async () => {
    const many = Array.from(
      { length: 520 },
      (_, i) => `https://200-200-${i}.test/`,
    );
    const shared = "https://200-200-shared.test/";
    const links = await collect([
      snapshot("/a", { links: [...many, shared] }),
      snapshot("/b", { links: [shared] }),
    ]);
    expect(links).toHaveLength(500);
    expect(links[0].url).toBe(shared);
  });

  it("confirms a HEAD ≥ 400 with GET and asks Googlebot only after a non-2xx", async () => {
    calls.length = 0;
    const links = await collect([
      snapshot("/", {
        links: ["https://405-200.test/", "https://404-404.test/"],
      }),
    ]);
    expect(links.map((l) => [l.browser?.status, l.bot?.status])).toEqual([
      [200, undefined],
      [404, 404],
    ]);
    expect(sort(calls, (a, b) => a.localeCompare(b))).toEqual([
      "GET https://404-404.test/ bot",
      "GET https://404-404.test/ browser",
      "GET https://405-200.test/ browser",
      "HEAD https://404-404.test/ browser",
      "HEAD https://405-200.test/ browser",
    ]);
  });

  it("probes a no-answer link once more at least 30 s later", async () => {
    vi.useFakeTimers();
    try {
      downUntil = Date.now() + 20_000;
      const pending = collect([
        snapshot("/", { links: ["https://down-200.test/"] }),
      ]);
      await vi.advanceTimersByTimeAsync(40_000);
      const [link] = await pending;
      expect(link.browser?.status).toBe(200);
    } finally {
      downUntil = Infinity;
      vi.useRealTimers();
    }
  });

  // WO-B30-005: DNS says the name does not exist (DoH Status 3), checked on
  // the first probe and again on the late re-probe.
  it("past the unit's time leaves the rest out and says how many", async () => {
    const result = await outboundCollector.collect(
      { ...ctx, deadline: Date.now() - 1 },
      {
        pages: {
          status: "ok",
          snapshots: [snapshot("/a", { links: ["https://200-200-x.test/"] })],
        },
      },
    );
    expect(result).toEqual({ status: "ok", links: [], unchecked: 1 });
  });

  it("names why a link got no answer; nxdomain only when DNS says so both times", async () => {
    vi.useFakeTimers();
    let dohCalls = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      const name = new URL(url).searchParams.get("name") ?? "";
      dohCalls++;
      // flaky.test: missing on the first lookup only.
      const missing =
        name.startsWith("gone") || (name.startsWith("flaky") && dohCalls <= 2);
      return Response.json({ Status: missing ? 3 : 0, Answer: [] });
    });
    try {
      const pending = collect([
        snapshot("/", {
          links: [
            "https://gone-x.test/",
            "https://slow-x.test/",
            "https://closed-x.test/",
            "https://flaky-x.test/",
          ],
        }),
      ]);
      await vi.advanceTimersByTimeAsync(120_000);
      const links = await pending;
      expect(links.map((l) => [l.url, l.browser, l.failure])).toEqual([
        ["https://gone-x.test/", null, "nxdomain"],
        ["https://slow-x.test/", null, "timeout"],
        ["https://closed-x.test/", null, "refused"],
        ["https://flaky-x.test/", null, "other"],
      ]);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
