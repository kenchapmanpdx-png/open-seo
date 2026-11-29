import { describe, expect, it } from "vitest";
import type { LighthouseData } from "@/server/features/handbook/contracts/render-data";
import { context, ORIGIN, statusOf } from "./check-test-fixtures";
import { textCompressionCheck } from "./text-compression";

const page = (
  path: string,
  uncompressed?: LighthouseData["pages"][number]["uncompressed"],
): LighthouseData["pages"][number] => ({
  url: `${ORIGIN}${path}`,
  formFactor: "mobile",
  environment: "lab",
  performance: 0.9,
  lcpMs: 1000,
  cls: 0,
  tbtMs: 0,
  lcpElement: null,
  storageKey: null,
  uncompressed,
});

const run = (pages: LighthouseData["pages"]) =>
  textCompressionCheck.run(context({ lighthouse: { status: "ok", pages } }));

describe("perf.text-compression (SUPP-30)", () => {
  it("own uncompressed files are one finding; third-party files are counted only", async () => {
    const app = {
      url: `${ORIGIN}/app.js`,
      totalBytes: 90_000,
      wastedBytes: 60_000,
    };
    const result = await run([
      page("/", [
        app,
        {
          url: "https://cdn.other.net/w.js",
          totalBytes: 9e5,
          wastedBytes: 6e5,
        },
      ]),
      page("/a", [app]),
    ]);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.title).toBe(
      "Text files served without compression (1)",
    );
    expect(result.findings[0]?.urls).toEqual([`${ORIGIN}/app.js`]);
    expect(result.findings[0]?.detail).toContain("on 2 measured pages");
    expect(result.findings[0]?.detail).toContain("1 third-party file(s)");
  });

  // B28 exit, antiquecandleco.com: Shopify pixel / Shop Pay iframe files,
  // each flagged on 1 of 26 runs, were served gzip live (record gap).
  it("a subresource flagged on one run only is not a finding; a page's own document is", async () => {
    const pixel = (n: number) => ({
      url: `${ORIGIN}/web-pixels/sandbox/p${n}`,
      totalBytes: 9000,
      wastedBytes: 7000,
    });
    const gap = await run([page("/", [pixel(1)]), page("/a", [pixel(2)])]);
    expect(gap.findings).toEqual([]);
    expect(statusOf(gap, "SUPP-30")).toBe("PASS");
    const doc = await run([
      page("/", [{ url: `${ORIGIN}/`, totalBytes: 9000, wastedBytes: 7000 }]),
      page("/a"),
    ]);
    expect(doc.findings[0]?.urls).toEqual([`${ORIGIN}/`]);
  });

  it("only third-party files: no finding", async () => {
    const result = await run([
      page("/", [
        {
          url: "https://cdn.other.net/w.js",
          totalBytes: 9e5,
          wastedBytes: 6e5,
        },
      ]),
    ]);
    expect(result.findings).toEqual([]);
    expect(statusOf(result, "SUPP-30")).toBe("PASS");
  });

  it("reports without the audit: N/A", async () => {
    expect(statusOf(await run([page("/")]), "SUPP-30")).toBe("NA");
  });
});
