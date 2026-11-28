import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CollectorContext } from "@/server/features/handbook/contracts/collectors";
import { createSidecarCollectors } from "./sidecar-collectors";

const certificate = createSidecarCollectors({
  url: "http://sidecar",
  token: "t",
})[3];

const unused = () => Promise.reject(new Error("site fetch not used"));
const ctx = (origin: string): CollectorContext => ({
  runId: "r1",
  origin,
  fetch: unused,
  fetchOffsite: unused,
  storeBody: async () => "k",
  log: () => {},
});

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(
    Response.json({
      validTo: "2026-12-01T00:00:00.000Z",
      subject: "example.com",
      altNames: ["example.com"],
      protocol: "TLSv1.3",
    }),
  );
});

describe("certificate collector", () => {
  it("reads the canonical host once through the sidecar /tls", async () => {
    const out = await certificate.collect(ctx("https://www.example.com"), {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://sidecar/tls");
    expect(JSON.parse(typeof init?.body === "string" ? init.body : "")).toEqual(
      {
        host: "www.example.com",
      },
    );
    expect(out).toMatchObject({
      status: "ok",
      host: "www.example.com",
      validTo: "2026-12-01T00:00:00.000Z",
      protocol: "TLSv1.3",
    });
  });

  it("an endpoint error reads unavailable with the reason, not a throw", async () => {
    fetchMock.mockResolvedValue(
      new Response("tls connect failed", { status: 502 }),
    );
    const out = await certificate.collect(ctx("https://example.com"), {});
    expect(out).toEqual({
      status: "unavailable",
      reason: "sidecar /tls 502: tls connect failed",
    });
  });

  it("a plain-HTTP site makes no call", async () => {
    const out = await certificate.collect(ctx("http://example.com"), {});
    expect(out).toEqual({
      status: "unavailable",
      reason: "site is not on HTTPS",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
