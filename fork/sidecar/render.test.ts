import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { render } from "./render";

/**
 * WO-B27-090 (run 113): a tag request whose response never finishes (seen on
 * antiquecandleco.com: Pinterest / Google Ads conversion fetches) must not hold
 * the render past its sidecar deadline; its size is unknown instead.
 */
describe.skipIf(!existsSync(chromium.executablePath()))("render", () => {
  it("returns when a request after load never finishes", async () => {
    const server = createServer((req, res) => {
      if (req.url === "/hang") {
        res.writeHead(200, { "content-type": "text/plain" });
        res.write("x");
        return;
      }
      res.writeHead(200, { "content-type": "text/html" });
      res.end(`<!doctype html><html lang="en"><head><title>t</title></head>
<body><main><h1>Shop</h1></main>
<script>addEventListener("load", () => fetch("/hang"));</script></body></html>`);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const browser = await chromium.launch();
    try {
      const result = await render(browser, {
        url: `http://127.0.0.1:${address.port}/`,
        javascript: true,
        viewport: "mobile",
        screenshot: "none",
        scrollToEnd: false,
        timeoutMs: 30_000,
        blockBeacons: true,
      });
      const hang = result.requests.find((r) => r.url.endsWith("/hang"));
      expect(hang?.transferBytes).toBeNull();
      expect(result.timingMs).toBeLessThan(15_000);
    } finally {
      await browser.close();
      server.closeAllConnections();
      server.close();
    }
  }, 30_000);
});
