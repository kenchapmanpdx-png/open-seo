import { describe, expect, it } from "vitest";
import type { PageSnapshot } from "@/server/features/handbook/contracts/collectors";
import { context, ORIGIN, snapshot, statusOf } from "./check-test-fixtures";
import { headTagsCheck } from "./head-tags";
import { pageStructureCheck } from "./page-structure";
import { resourceStatusCheck } from "./resource-status";
import { securityHeadersCheck } from "./security-headers";

// WO-B28-001 proof rows for Semrush issue ids 101–223 that had no test at
// the mapped check's entry point.

const withH1 = (h1: string[]): PageSnapshot => {
  const base = snapshot("/a");
  return {
    ...base,
    h1,
    head: { ...base.head, title: "A · Brand", metaDescription: "About A" },
  };
};

const h1Finding = async (h1: string[]) =>
  (
    await headTagsCheck.run(
      context({ pages: { status: "ok", snapshots: [withH1(h1)] } }),
    )
  ).findings.find((f) => f.title.includes("not exactly one H1"));

describe("B28 Semrush proof (101–223)", () => {
  it("S103 missing h1 opens P4-01", async () => {
    expect((await h1Finding([]))?.detail).toContain("0 H1s");
  });

  it("S104 multiple h1 tags open P4-01", async () => {
    expect((await h1Finding(["One", "Two"]))?.detail).toContain("2 H1s");
  });

  it("S211 a broken external script opens SUPP-20", async () => {
    const result = await resourceStatusCheck.run(
      context({
        resources: {
          status: "ok",
          found: 1,
          resources: [
            {
              url: "https://cdn.other.net/app.js",
              kind: "js",
              sourceUrls: [`${ORIGIN}/`],
              probe: {
                status: 404,
                finalUrl: "https://cdn.other.net/app.js",
                method: "HEAD",
              },
            },
          ],
        },
      }),
    );
    expect(statusOf(result, "SUPP-20")).toBe("OPEN");
    expect(result.findings[0]?.detail).toContain("cdn.other.net/app.js");
  });

  it("S205 no HSTS header opens P8-01", async () => {
    const result = await securityHeadersCheck.run(
      context({
        headers: {
          status: "ok",
          responses: [
            {
              url: `${ORIGIN}/`,
              status: 200,
              headers: [["content-type", "text/html"]],
            },
          ],
        },
      }),
    );
    expect(statusOf(result, "P8-01")).toBe("OPEN");
    expect(result.findings[0]?.title).toContain("Strict-Transport-Security");
  });

  it("S222 a page with no <main> landmark opens P4-08", async () => {
    const base = snapshot("/");
    const page: PageSnapshot = {
      ...base,
      markup: {
        ...base.markup,
        mainCount: 0,
        headings: [{ level: 1, text: "Title", landmark: null }],
      },
    };
    const result = await pageStructureCheck.run(
      context({ pages: { status: "ok", snapshots: [page] } }),
    );
    expect(statusOf(result, "P4-08")).toBe("OPEN");
  });
});
