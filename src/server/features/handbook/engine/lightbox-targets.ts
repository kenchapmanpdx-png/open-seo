import { Parser } from "htmlparser2";

/**
 * Pages a script opens in a lightbox instead of linking them:
 * `<a href="#" data-src="/page">` / `<a data-href="/page">`, resolved against
 * `baseUrl`. Used for crawl discovery only, never as links (B31 WO-001:
 * apexhm.com serves its funnel links this way to every non-phone user
 * agent, so `href`-only discovery read them only from the phone copy).
 */
export function lightboxTargets(html: string, baseUrl: string): string[] {
  const targets = new Set<string>();
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name !== "a") return;
      for (const raw of [attrs["data-src"], attrs["data-href"]]) {
        if (raw && URL.canParse(raw, baseUrl))
          targets.add(new URL(raw, baseUrl).href);
      }
    },
  });
  parser.write(html);
  parser.end();
  return [...targets];
}
