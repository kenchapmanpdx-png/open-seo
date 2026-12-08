import { describe, expect, it } from "vitest";
import type { VariantsData } from "@/server/features/handbook/contracts/collectors";
import { context, statusOf } from "./check-test-fixtures";
import { deviceVaryCheck } from "./supp-device";

type Device = NonNullable<VariantsData["device"]>[number];

const probe = (over: Partial<Device> = {}): Device => ({
  url: "https://example.com/",
  vary: "Accept-Encoding",
  desktopLinks: 20,
  mobileLinks: 29,
  differing: ["https://example.com/apply/"],
  ...over,
});

const run = (device: Device[]) =>
  deviceVaryCheck.run(
    context({ variants: { status: "ok", probes: [], device } }),
  );

// WO-B31-013: apexhm.com served 29 vs 20 internal links by device with
// `Vary: Accept-Encoding` only.
describe("SUPP-33 device-dependent HTML without Vary: User-Agent", () => {
  it("opens when the link sets differ and Vary lacks User-Agent", async () => {
    const result = await run([probe()]);
    expect(statusOf(result, "SUPP-33")).toBe("OPEN");
    expect(result.findings[0].detail).toContain(
      "https://example.com/ — smartphone 29 links, desktop 20; Vary: Accept-Encoding",
    );
    expect(result.findings[0].severity).toBe("S3");
  });

  it("passes when Vary names User-Agent, the sets match, or a probe failed", async () => {
    expect(
      statusOf(
        await run([probe({ vary: "Accept-Encoding, User-Agent" })]),
        "SUPP-33",
      ),
    ).toBe("PASS");
    expect(
      statusOf(
        await run([probe({ mobileLinks: 20, differing: [] })]),
        "SUPP-33",
      ),
    ).toBe("PASS");
    expect(statusOf(await run([probe({ mobileLinks: null })]), "SUPP-33")).toBe(
      "PASS",
    );
  });
});
