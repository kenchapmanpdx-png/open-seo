import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CrawledPageResult } from "@/server/lib/audit/types";

const mocks = vi.hoisted(() => ({
  claimChunk: vi.fn(),
  getStats: vi.fn(),
  recordBatch: vi.fn(),
  releaseUrls: vi.fn(),
  insertCrawledBatch: vi.fn(),
  getCrawlThrottle: vi.fn(),
  saveCrawlThrottle: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("cloudflare:workflows", () => ({
  NonRetryableError: class extends Error {},
}));
vi.mock("@/server/features/audit/AuditScratchpad", () => ({
  getAuditScratchpad: () => mocks,
}));
vi.mock("@/server/features/audit/repositories/AuditRepository", () => ({
  AuditRepository: {
    insertCrawledBatch: mocks.insertCrawledBatch,
    updateAuditProgress: vi.fn(),
  },
}));
vi.mock("@/server/lib/audit/progress-kv", () => ({
  AuditProgressKV: { pushCrawledUrls: vi.fn() },
}));
vi.mock("@/server/workflows/pgStep", () => ({
  pgStep: (
    _step: unknown,
    _name: unknown,
    _config: unknown,
    fn: () => unknown,
  ) => fn(),
}));
vi.mock("@/server/lib/audit/ids", () => ({
  deterministicAuditRowId: async (_auditId: string, url: string) => url,
  sha256Hex: async () => "content-hash",
}));

import { runCrawlPhase } from "@/server/workflows/siteAuditWorkflowCrawl";
import { parseRobotsTxt } from "@/server/lib/audit/discovery";

const ORIGIN = "https://example.com";
let saved: CrawledPageResult[];

beforeEach(async () => {
  // Load the lazy HTML parser before advancing the fake network clock.
  await import("@/server/lib/audit/page-analyzer");
  vi.useFakeTimers();
  vi.setSystemTime(0);
  saved = [];
  const stats = async () => ({
    attempted: saved.length,
    pending: 1 - saved.length,
    seen: 1,
  });
  mocks.claimChunk.mockImplementation(async () => ({
    urls:
      saved.length === 0
        ? [{ url: `${ORIGIN}/`, depth: 0, inSitemap: false }]
        : [],
    isRetry: false,
  }));
  mocks.getStats.mockImplementation(stats);
  mocks.recordBatch.mockImplementation(stats);
  mocks.insertCrawledBatch.mockImplementation(
    async (_audit, pages: CrawledPageResult[]) => {
      saved.push(...pages);
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
});

// apexhm.com: funnel pages are linked as `<a href="#" data-src="/funnels/x">`
// for every non-phone user agent, so following `href` alone read them only
// when the site's cache happened to hold the phone copy.
it("queues a same-origin page named only in an anchor's data-src or data-href, without storing it as a link", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(
        `<html><title>A page</title><body><h1>A page</h1>` +
          `<a href="#" data-src="${ORIGIN}/funnels/a-site-1.secure-clix.com">Open</a>` +
          `<a data-href="/funnels/b">Menu</a>` +
          `<a href="#" data-src="https://other.com/x">Off-site</a></body></html>`,
        { headers: { "content-type": "text/html" } },
      ),
  );
  const result = runCrawlPhase(
    {
      do: vi.fn(),
      sleep: vi.fn(),
      sleepUntil: vi.fn(),
      waitForEvent: vi.fn(),
    },
    {
      auditId: "audit",
      workflowInstanceId: "workflow",
      origin: ORIGIN,
      maxPages: 1,
      seededCount: 1,
      renderJavaScript: false,
      robots: parseRobotsTxt(ORIGIN, ""),
      renderUsage: { cloudflareAttempts: 0, contextCredits: 0 },
    },
  );
  await vi.runAllTimersAsync();
  await result;

  expect(mocks.recordBatch.mock.calls[0]?.[0]).toMatchObject({
    discovered: [
      { url: `${ORIGIN}/funnels/a-site-1.secure-clix.com`, depth: 1 },
      { url: `${ORIGIN}/funnels/b`, depth: 1 },
    ],
  });
  expect(saved[0]?.links).toEqual([]);
});
