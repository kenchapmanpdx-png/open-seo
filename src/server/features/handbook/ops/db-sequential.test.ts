import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * WO-B31-006 d (WO-B13-F01): page-load paths run their database queries one
 * at a time. `Promise.all` over the request's single pooled client stalled
 * past 5 s on 6 of 7 requests (sequential: 0.7 s).
 */
const HOT_PATHS = [
  "src/server/features/handbook/repositories/HandbookReportRepository.ts",
  "src/server/features/handbook/services/HandbookService.ts",
  "src/server/features/ai-traffic/functions.ts",
  "src/server/features/ai-traffic/aiTrafficService.ts",
  "src/server/features/bing/bingService.ts",
  "src/server/features/bing/functions.ts",
];

describe("database queries on page-load paths", () => {
  it.each(HOT_PATHS)("%s has no Promise.all", (path) => {
    expect(readFileSync(path, "utf8")).not.toMatch(/Promise\.all\(/);
  });
});
