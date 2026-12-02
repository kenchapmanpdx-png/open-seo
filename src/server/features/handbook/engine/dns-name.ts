/**
 * ADR-044: does DNS say this host name does not exist? One DNS-over-HTTPS
 * question (the same public resolver the upstream URL policy uses). Only a
 * definite NXDOMAIN answer (`Status` 3) counts; a resolver error, timeout or
 * any other answer is "not known missing".
 */
const DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";
const NXDOMAIN = 3;

export async function dnsNameMissing(host: string): Promise<boolean> {
  try {
    const res = await fetch(
      `${DOH_ENDPOINT}?name=${encodeURIComponent(host)}&type=A`,
      {
        headers: { Accept: "application/dns-json" },
        signal: AbortSignal.timeout(2_500),
      },
    );
    if (!res.ok) return false;
    const body: unknown = await res.json();
    return (
      typeof body === "object" &&
      body !== null &&
      "Status" in body &&
      body.Status === NXDOMAIN
    );
  } catch {
    return false;
  }
}
