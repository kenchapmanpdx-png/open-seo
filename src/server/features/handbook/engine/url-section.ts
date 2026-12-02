/**
 * WO-B30-003: a URL's top-level section = its first path segment
 * (`/funnels/a/` → `funnels`); the home page has none. The soft-404 probe
 * picks sections with it and P3-10 reads a section probe back with it.
 */
export function sectionOf(url: string): string | null {
  return new URL(url).pathname.split("/").find(Boolean) ?? null;
}

/** Section of a probe URL `/<section>/<unknown>`; null for a root probe. */
export function probeSectionOf(url: string): string | null {
  const segments = new URL(url).pathname.split("/").filter(Boolean);
  return segments.length >= 2 ? segments[0] : null;
}
