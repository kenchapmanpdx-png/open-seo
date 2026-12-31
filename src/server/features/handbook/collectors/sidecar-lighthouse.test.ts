import { describe, expect, it } from "vitest";
import type {
  CollectedData,
  CollectorContext,
} from "@/server/features/handbook/contracts/collectors";
import type { LighthouseData } from "@/server/features/handbook/contracts/render-data";
import { ORIGIN } from "../checks/check-test-fixtures";
import { lighthouseTemplates } from "./sidecar-lighthouse";
import { UNIT_TIME_LIMIT } from "./sidecar-per-url";

const href = (path: string) => `${ORIGIN}${path}`;
const ids = ["/", "/a", "/b", "/c"];
const collected: Partial<CollectedData> = {
  templates: {
    status: "ok",
    templates: ids.map((t) => ({
      key: t,
      urlPattern: t,
      skeletonHash: t,
      urls: [href(t), ...(t === "/c" ? [href("/c/2"), href("/c/3")] : [])],
      samples: [{ url: href(t), rank: 1, reason: "first" }],
    })),
  },
};
const unused = () => Promise.reject(new Error("site fetch not used"));
const ctx: CollectorContext = {
  runId: "r1",
  origin: ORIGIN,
  fetch: unused,
  fetchOffsite: unused,
  storeBody: async () => "k",
  log: () => {},
};

type Page = LighthouseData["pages"][number];

/** The first `room` runs are measured; the rest meet the unit's time limit. */
function runner(room: number, broken: string[] = []) {
  const asked: string[] = [];
  let used = 0;
  const run = (formFactor: Page["formFactor"]) => async (url: string) => {
    if (used >= room) return { ok: false as const, reason: UNIT_TIME_LIMIT };
    used += 1;
    asked.push(`${formFactor} ${url.slice(ORIGIN.length)}`);
    if (broken.includes(url))
      return { ok: false as const, reason: "no reading" };
    const page: Page = {
      url,
      formFactor,
      environment: "e",
      performance: 0.5,
      lcpMs: url === href("/c") ? 9000 : 1000,
      cls: 0,
      tbtMs: 0,
      lcpElement: null,
      storageKey: "k",
    };
    return { ok: true as const, value: page };
  };
  return { run, asked };
}

const both = async (first: number, broken: string[] = []) => {
  const one = runner(first, broken);
  const part1 = await lighthouseTemplates(ctx, collected, one.run);
  const two = runner(99);
  const part2 = await lighthouseTemplates(
    ctx,
    { ...collected, lighthouse: part1 },
    two.run,
  );
  return { one, two, part1, part2 };
};

describe("lighthouseTemplates in two parts (B33 WO-003)", () => {
  it("measures in the second part what the first had no time for", async () => {
    const { part1, part2, two } = await both(2);
    if (part1?.status !== "ok" || part2?.status !== "ok")
      throw new Error("no pages");
    expect(part1.pages).toHaveLength(2);
    expect(part1.missed).toHaveLength(3);
    // The slow template's two extra pages follow, as in one long part.
    expect(two.asked).toEqual([
      "mobile /b",
      "mobile /c",
      "desktop /",
      "mobile /c/2",
      "mobile /c/3",
    ]);
    expect(part2.pages).toHaveLength(7);
    expect(part2.missed).toBeUndefined();
  });

  it("measures the escalated pages the first part had no time for", async () => {
    const { two, part2 } = await both(6);
    expect(two.asked).toEqual(["mobile /c/3"]);
    expect(part2?.status === "ok" && part2.pages).toHaveLength(7);
  });

  it("hands the pages on without a new run when nothing was left over", async () => {
    const { two, part1, part2 } = await both(99, [href("/a")]);
    expect(two.asked).toEqual([]);
    expect(part2).toBe(part1);
    expect(part2?.status === "ok" && part2.missed).toEqual([
      { url: href("/a"), reason: "no reading" },
    ]);
  });
});
