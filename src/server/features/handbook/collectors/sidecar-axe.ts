import { normalizeUrl } from "@/server/features/handbook/checks/support";
import type { Collector } from "@/server/features/handbook/contracts/collectors";
import { axeResponseSchema } from "@/server/features/handbook/contracts/sidecar";
import type { createSidecarCall } from "./sidecar-call";
import { axePage } from "./sidecar-page-facts";
import { perUrl, withMissed, type Missed } from "./sidecar-per-url";
import { livePageUrls, sampleUrls } from "./sidecar-targets";

/**
 * axe on the pages the render collector reads. Pages the render already read
 * with axe are taken from there; only the rest are opened again (ADR-046).
 */
export const createAxeCollector = ({
  full,
  sidecar,
  startUnit,
}: ReturnType<typeof createSidecarCall> & {
  full: boolean;
}): Collector<"axe"> => ({
  key: "axe",
  dependsOn: full ? ["templates", "pages"] : ["templates"],
  collect: async (ctx, collected) => {
    startUnit(ctx.deadline);
    const samples = sampleUrls(collected);
    const urls = full && samples ? livePageUrls(collected) : samples;
    const rendered =
      collected.render?.status === "ok" ? collected.render.pages : [];
    const measured = new Map(
      rendered.flatMap((p) =>
        p.axe ? [[normalizeUrl(p.url), p.axe] as const] : [],
      ),
    );
    const missed: Missed = [];
    const result = await perUrl(
      ctx,
      "axe",
      urls,
      async (url) => {
        const known = measured.get(normalizeUrl(url));
        if (known) return { ok: true, value: { ...known, url } };
        const res = await sidecar(
          "/axe",
          { url, viewport: "mobile", scrollToEnd: true },
          axeResponseSchema,
        );
        if (!res.ok) return res;
        return { ok: true, value: axePage(url, res.value) };
      },
      (url, reason) => missed.push({ url, reason }),
    );
    return withMissed(result, missed);
  },
});
