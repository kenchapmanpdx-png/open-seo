/**
 * One device-probe row (WO-B31-013, SUPP-33): a URL fetched with a unique
 * query string as the Handbook agent and as a smartphone browser. Link
 * counts are same-host `<a href>` URLs; null = that fetch failed.
 * `differing` = up to 10 URLs in one copy only; `vary` = the plain URL's
 * `Vary` header. Additive, not K3; 1.14.0
 */
export type DeviceProbeRow = {
  url: string;
  vary: string | null;
  desktopLinks: number | null;
  mobileLinks: number | null;
  differing: readonly string[];
};
