import { describe, expect, it } from "vitest";
import type { VariantsData } from "@/server/features/handbook/contracts/collectors";
import { context, ORIGIN, snapshot, statusOf } from "./check-test-fixtures";
import { urlVariantsCheck } from "./url-variants";

type Probe = VariantsData["probes"][number];

function probe(
  kind: Probe["kind"],
  url: string,
  hops: [string, number][],
  status = 200,
  finalUrl = `${ORIGIN}/`,
): Probe {
  return {
    kind,
    url,
    finalUrl,
    status,
    redirectChain: hops.map(([u, s]) => ({ url: u, status: s })),
    title: null,
    words: 0,
  };
}

const run = (probes: Probe[], links: string[] = []) =>
  urlVariantsCheck.run(
    context({
      variants: { status: "ok", probes },
      pages: { status: "ok", snapshots: [snapshot("/", { links })] },
    }),
  );

describe("crawl.url-variants", () => {
  it("opens P3-01 at S4 on a permanent two-hop chain, S1 on a 302", async () => {
    const chain = await run([
      probe("http-apex", "http://example.com/", [
        ["http://example.com/", 301],
        ["https://www.example.com/", 301],
      ]),
    ]);
    expect(statusOf(chain, "P3-01")).toBe("OPEN");
    expect(chain.findings[0]?.severity).toBe("S4");
    const temporary = await run([
      probe("http-apex", "http://example.com/", [["http://example.com/", 302]]),
    ]);
    expect(temporary.findings[0]?.severity).toBe("S1");
  });

  it("opens P3-01 when plain HTTP serves a bot an interstitial despite the redirect", async () => {
    const url = "http://example.com/about";
    const result = await urlVariantsCheck.run(
      context({
        variants: {
          status: "ok",
          probes: [
            probe("http-apex", "http://example.com/", [
              ["http://example.com/", 301],
            ]),
          ],
        },
        pages: { status: "ok", snapshots: [snapshot("/")] },
        botFetch: {
          status: "ok",
          fetches: [
            {
              url,
              bot: "PerplexityBot",
              status: 200,
              finalUrl: url,
              bytes: 300,
              words: 9,
              bodySha256: "c",
              blockedReason: "interstitial:openresty",
            },
          ],
        },
      }),
    );
    expect(statusOf(result, "P3-01")).toBe("OPEN");
    expect(result.findings[0]?.severity).toBe("S1");
    expect(result.findings[0]?.urls).toEqual([url]);
  });

  it("opens P3-01 on a public site served over plain HTTP only, not on a private-address host", async () => {
    const httpOnly = (origin: string) =>
      urlVariantsCheck.run({
        ...context({
          variants: { status: "ok", probes: [] },
          pages: {
            status: "ok",
            snapshots: [snapshot("/", { canonical: `${origin}/` })],
          },
        }),
        origin,
      });
    const site = await httpOnly("http://example.com");
    expect(statusOf(site, "P3-01")).toBe("OPEN");
    expect(site.findings[0]?.severity).toBe("S1");
    const fixture = await httpOnly("http://127.0.0.1.nip.io:4000");
    expect(statusOf(fixture, "P3-01")).toBe("NA");
  });

  it("passes P3-01 on one 301 hop to the canonical origin", async () => {
    const result = await run([
      probe("http-apex", "http://example.com/", [["http://example.com/", 301]]),
    ]);
    expect(statusOf(result, "P3-01")).toBe("PASS");
  });

  it("passes P3-02 when the toggled slash 404s and opens on 200", async () => {
    const toggled = `${ORIGIN}/about/`;
    const notFound = await run([
      probe("trailing-slash", toggled, [], 404, toggled),
    ]);
    expect(statusOf(notFound, "P3-02")).toBe("PASS");
    const duplicate = await run([
      probe("trailing-slash", toggled, [], 200, toggled),
    ]);
    expect(statusOf(duplicate, "P3-02")).toBe("OPEN");
  });

  it("passes P3-03 when index.html 301s to /, opens when a page links to it", async () => {
    const index = probe("index-html", `${ORIGIN}/index.html`, [
      [`${ORIGIN}/index.html`, 301],
    ]);
    expect(statusOf(await run([index]), "P3-03")).toBe("PASS");
    expect(statusOf(await run([index], ["/index.html"]), "P3-03")).toBe("OPEN");
  });

  it("passes P3-03 when /index.html redirects to a 404 (WO-B25-004)", async () => {
    const gone = `${ORIGIN}/index.html/`;
    const to404 = probe(
      "index-html",
      `${ORIGIN}/index.html`,
      [[`${ORIGIN}/index.html`, 301]],
      404,
      gone,
    );
    expect(statusOf(await run([to404]), "P3-03")).toBe("PASS");
    // Guards: a 200 without redirect and a temporary hop to / still open.
    const served = probe("index-html", `${ORIGIN}/index.html`, [], 200);
    expect(statusOf(await run([served]), "P3-03")).toBe("OPEN");
    const temporary = probe("index-html", `${ORIGIN}/index.html`, [
      [`${ORIGIN}/index.html`, 302],
    ]);
    expect(statusOf(await run([temporary]), "P3-03")).toBe("OPEN");
  });

  it("opens P3-12 at S4 when /page/2/ serves the homepage, nothing on 404", async () => {
    const home = snapshot("/");
    const pages = {
      status: "ok" as const,
      snapshots: [{ ...home, head: { ...home.head, title: "Home" } }],
    };
    const paged = (status: number, title: string | null) => ({
      ...probe("paginated-home", `${ORIGIN}/page/2/`, [], status),
      finalUrl: `${ORIGIN}/page/2/`,
      title,
      words: 98,
    });
    const copy = await urlVariantsCheck.run(
      context({
        variants: { status: "ok", probes: [paged(200, "Home")] },
        pages,
      }),
    );
    expect(statusOf(copy, "P3-12")).toBe("OPEN");
    expect(copy.findings[0]?.severity).toBe("S4");
    const missing = await urlVariantsCheck.run(
      context({
        variants: { status: "ok", probes: [paged(404, null)] },
        pages,
      }),
    );
    expect(missing.findings).toEqual([]);
  });

  it("notes an upper-case path that answers 200 under P3-03 without a finding", async () => {
    const upper = `${ORIGIN}/CONTACT/`;
    const result = await run([probe("uppercase-path", upper, [], 200, upper)]);
    expect(result.findings).toEqual([]);
    expect(result.statuses.find((s) => s.itemId === "P3-03")?.note).toContain(
      "/CONTACT/ answers 200",
    );
  });
});
