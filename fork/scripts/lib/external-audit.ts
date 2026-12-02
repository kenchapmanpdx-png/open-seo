// External audit export importer (B17 WO-B17-011, DEPENDABILITY §9 #11).
// Reads a Semrush Site Audit export (xlsx or csv), an Ahrefs issue list or a
// Screaming Frog issues_overview_report.csv (WO-B30-004), maps each issue to Handbook
// registry / SUPP ids and lists misses both ways against a Handbook report.json.
// xlsx = zip of XML parts: read with node:zlib, no new dependency.
import { inflateRawSync } from "node:zlib";

type Row = string[];

// ---------- xlsx / csv ----------

function unzip(buf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  // End of central directory: signature 0x06054b50, within the last 64 KB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip file (no end of central directory)");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("bad zip entry");
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const dataStart =
      local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + size);
    if (method === 0) files.set(name, raw);
    else if (method === 8) files.set(name, inflateRawSync(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

function xmlText(s: string): string {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}

function colIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Every sheet of an xlsx workbook as rows of cell strings, in sheet order. */
export function readXlsx(buf: Buffer): { name: string; rows: Row[] }[] {
  const files = unzip(buf);
  const shared = [
    ...(files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "").matchAll(
      /<si>([\s\S]*?)<\/si>/g,
    ),
  ].map((m) => xmlText(m[1]));
  const sheets = [...files.keys()]
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => Number(/\d+/.exec(a)?.[0]) - Number(/\d+/.exec(b)?.[0]));
  return sheets.map((name) => {
    const xml = files.get(name)?.toString("utf8") ?? "";
    const rows: Row[] = [];
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row: Row = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1];
        const body = c[2] ?? "";
        const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
        const type = /\bt="(\w+)"/.exec(attrs)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let value = "";
        if (type === "s" && v !== undefined) value = shared[Number(v)] ?? "";
        else if (type === "inlineStr") value = xmlText(body);
        else if (v !== undefined) value = xmlText(v);
        row[ref ? colIndex(ref) : row.length] = value;
      }
      rows.push(Array.from(row, (x) => x ?? ""));
    }
    return { name, rows };
  });
}

/** RFC 4180 CSV (comma or semicolon, detected on the header line). */
export function readCsv(text: string): Row[] {
  const body = text.replace(/^﻿/, "");
  const firstLine = body.split(/\r?\n/, 1)[0] ?? "";
  const sep =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0)
      ? ";"
      : ",";
  const rows: Row[] = [];
  let row: Row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && body[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// ---------- issue extraction ----------

export type ExportIssue = {
  name: string;
  failed: number;
  urls: string[];
  /** Target URL per page URL (link checks, orphan rows), when exported. */
  targets?: Record<string, string[]>;
};

const ISSUE_HEADER = /^(issue|issue name|issue title|check|check name|title)$/i;
const COUNT_HEADER =
  /^(failed|pages|failed checks|count|number of (pages|issues)|issues|affected pages|urls)$/i;
const URL_HEADER = /^(page url|url|page|source url|address)$/i;
const TARGET_HEADER = /^(target url|target|link url|destination url)$/i;

function toCount(v: string): number {
  const n = Number(v.replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Issues from one table. Long form: a row per issue (Issue + count column),
 * or a row per issue × page (Issue + URL column). Wide form (Semrush "pages"
 * export): a row per page, one column per issue; a non-empty, non-zero cell
 * counts the page as failed.
 */
export function issuesFromRows(rows: Row[]): ExportIssue[] {
  const headerAt = rows.findIndex((r) => r.filter((c) => c.trim()).length >= 2);
  if (headerAt < 0) return [];
  const header = rows[headerAt].map((h) => h.trim());
  const data = rows.slice(headerAt + 1);
  const issueCol = header.findIndex((h) => ISSUE_HEADER.test(h));
  const countCol = header.findIndex((h) => COUNT_HEADER.test(h));
  const urlCol = header.findIndex((h) => URL_HEADER.test(h));
  const targetCol = header.findIndex((h) => TARGET_HEADER.test(h));
  const byName = new Map<string, ExportIssue>();
  const add = (name: string, failed: number, url?: string, target?: string) => {
    const key = name.trim();
    if (!key) return;
    const issue = byName.get(key) ?? { name: key, failed: 0, urls: [] };
    issue.failed += failed;
    if (url && !issue.urls.includes(url)) issue.urls.push(url);
    if (url && target) {
      issue.targets ??= {};
      (issue.targets[url] ??= []).push(target);
    }
    byName.set(key, issue);
  };
  if (issueCol >= 0) {
    for (const r of data) {
      const url = urlCol >= 0 ? r[urlCol]?.trim() : undefined;
      const target = targetCol >= 0 ? r[targetCol]?.trim() : undefined;
      const failed = countCol >= 0 ? toCount(r[countCol] ?? "") : 1;
      add(r[issueCol] ?? "", failed, url, target);
    }
    return [...byName.values()];
  }
  if (urlCol < 0) return [];
  header.forEach((h, col) => {
    if (col === urlCol || !h) return;
    for (const r of data) {
      const v = (r[col] ?? "").trim();
      if (v && v !== "0" && !/^(false|no)$/i.test(v)) add(h, 1, r[urlCol]);
    }
    if (!byName.has(h)) add(h, 0);
  });
  return [...byName.values()];
}

// ---------- mapping ----------

type Mapping = { ids: string[] } | { skip: string } | { siteAudit: string };

const ids = (...x: string[]): Mapping => ({ ids: x });
const skip = (reason: string): Mapping => ({ skip: reason });
const sa = (code: string): Mapping => ({ siteAudit: code });
const WRONG_NAME =
  "start check: the run does not start and names the wrong-name certificate (ADR-042)";
const NO_CIPHERS =
  "cap note: needs a scan of every cipher suite; the negotiated protocol is SUPP-28 (ADR-042)";

/**
 * Semrush Site Audit check names → Handbook ids. Source: the 101-check catalog
 * in fork/fixtures/audits/salonvata.com-app-vs-semrush-2026-11-19.md (Note
 * column) and the B17 #10 dispositions. `siteAudit` = upstream Site Audit only;
 * `skip` = no ranking / GEO value per the handbook, or a recorded cap.
 */
const SEMRUSH_MAP: Record<string, Mapping> = {
  "5xx errors": ids("P3-08", "P3-12"),
  "4xx errors": ids("P3-08", "P3-12"),
  "Title tag is missing or empty": ids("P4-01"),
  "Blocked from crawling": ids("P3-14", "P3-15"),
  "Duplicate title tag": ids("P4-01"),
  "Duplicate content": ids("P3-12", "SUPP-17"),
  "Broken internal links": ids("P3-08"),
  "Pages not crawled": ids("P3-13"),
  "DNS resolution issue": skip(
    "start check: the run does not start and names the DNS failure (B27 WO-002)",
  ),
  "We couldn't open the page's URL": ids("P3-13"),
  "Broken external links": ids("P5-13"),
  "Broken internal images": ids("SUPP-20"),
  "Broken external images": ids("SUPP-20"),
  "Duplicate meta descriptions": ids("P4-01"),
  "Invalid robots.txt format": ids("SUPP-29"),
  "Invalid sitemap.xml format": ids("P3-12"),
  "Incorrect pages found in sitemap.xml": ids("P3-12"),
  "www resolve issues": ids("P3-01"),
  "Viewport not configured": ids("P4-04"),
  "Large HTML page size": ids("P2-05"),
  "Missing canonical tags in AMP pages": skip("AMP"),
  "Issues with hreflang values": ids("P3-24"),
  "Hreflang conflicts within page source code": ids("P3-24"),
  "Issues with incorrect hreflang links": ids("P3-24"),
  "Non-secure pages": ids("P3-01"),
  // WO-B28-004 (ADR-042): certificate facts from the sidecar `/tls`.
  "Certificate Expiration": ids("SUPP-28"),
  "Old security protocol version": ids("SUPP-28"),
  "Certificate registered to incorrect name": skip(WRONG_NAME),
  "Issues with mixed content": ids("SUPP-21"),
  "Links lead to HTTP pages for HTTPS site": ids("SUPP-22"),
  "Neither canonical URL nor 301 redirect from HTTP homepage": ids("P3-01"),
  "Redirect chains and loops": ids("P3-08", "P3-01"),
  "AMP Pages with HTML Issues": skip("AMP"),
  "AMP Pages with Style and Layout Issues": skip("AMP"),
  "AMP Pages with Templating Issues": skip("AMP"),
  "Broken canonical URLs": ids("P3-04"),
  "Multiple canonical URLs": ids("P3-04"),
  "Meta refresh redirects": ids("SUPP-23"),
  "Broken internal JavaScript and CSS files": ids("SUPP-20"),
  "Insecure encryption algorithms": skip(NO_CIPHERS),
  "Sitemap file too large": ids("P3-12"),
  "Malformed links": ids("SUPP-24"),
  // Semrush validates values too: empty / relative values are P6-02 (B18).
  "Structured data that contains markup errors": ids("P6-08", "P6-02"),
  "Viewport width not set": ids("P4-04"),
  // WO-B28-002 #9: default skip; say "add the Semrush length checks" to add it as S4 info.
  "Title element is too short": skip(
    "title length floor (default skip, WO-B28-002)",
  ),
  "Title element is too long": ids("P4-01"),
  "Missing h1": ids("P4-01", "P4-08"),
  "Multiple h1 tags": ids("P4-01"),
  "Duplicate content in h1 and title": skip("no ranking evidence"),
  "Missing meta description": ids("P4-03"),
  "Too many on-page links": skip("no ranking evidence"),
  "Temporary redirects": ids("SUPP-25"),
  "Missing ALT attributes": ids("P8-04"),
  "Slow page load speed": ids("P7-09"),
  "Low text to HTML ratio": skip("handbook rule: ignore"),
  "Too many URL parameters": skip("low value"),
  // WO-B28-002 #10: hreflang sets stay P3-24; the <html lang> half is SUPP-31.
  "Missing hreflang and lang attributes": ids("P3-24", "SUPP-31"),
  // WO-B28-002 #11: header charset, <meta charset> or http-equiv.
  "Encoding not declared": ids("SUPP-32"),
  "Doctype not declared": ids("SUPP-26"),
  // WO-B28-002 #12: default skip; thin pages are judged by content, not a word floor.
  "Low word count": skip(
    "word-count floor beyond thin-content (default skip, WO-B28-002)",
  ),
  "Incompatible plugins used": skip("Flash / Java era"),
  "Frames used": skip("rare"),
  "Underscores in URL": skip("no ranking effect"),
  // WO-B28-003: overrides the B18 skip on Ken's order (revert: "skip internal nofollow").
  "Nofollow attributes in internal links": ids("SUPP-27"),
  "Sitemap.xml not specified in robots.txt": ids("P3-19"),
  "Sitemap.xml not found": ids("P3-12"),
  "HTTPS encryption not used": ids("P3-01"),
  "No SNI support": skip("rare"),
  "HTTP URLs in sitemap.xml for HTTPS site": ids("P3-19"),
  "Uncompressed pages": ids("SUPP-30"),
  "Disallowed internal resources": ids("P3-20"),
  "Uncompressed JavaScript and CSS files": ids("SUPP-30"),
  "Uncached JavaScript and CSS files": ids("P7-07"),
  "Too large JavaScript and CSS total size": ids("P2-05", "P7-05"),
  // WO-B28-002 #14: default skip; the byte weight is P2-05 / P7-05.
  "Too many JavaScript and CSS files": skip(
    "JS / CSS file count (default skip, WO-B28-002)",
  ),
  "Unminified JavaScript and CSS files": skip(
    "CWV effect only, measured by P7-09",
  ),
  "Warning - Too long URLs": skip("low value"),
  "Llms.txt not found": skip("handbook: no proven effect"),
  "Too long URLs": skip("low value"),
  "Nofollow attributes in external links": skip("info only"),
  "Robots.txt not found": ids("P3-15"),
  "Hreflang language mismatch issues": ids("P3-24"),
  "No HSTS support": ids("P8-01", "P8-05"),
  "Orphaned pages (Google Analytics)": skip(
    "cap note: needs GA4 landing pages (EP-7: no traffic data in REVIEW)",
  ),
  "Orphaned sitemap pages": ids("P3-12"),
  "Pages have high Document Interactive Time": ids("P7-09"),
  "Blocked by X-Robots-Tag: noindex HTTP header": ids("P3-14"),
  // WO-B28-002 #15: own-host blocks are P3-20; third-party robots.txt would need new fetches.
  "Disallowed external resources": skip(
    "third-party robots.txt not fetched (B28 zero-new-fetch rule)",
  ),
  "Broken external JavaScript and CSS files": ids("SUPP-20"),
  // WO-B28-002 #12 (S212): handbook §0 names "click depth ≤ 3" a heuristic, not enforcement-grade; no §41 item.
  "Page crawl depth": skip(
    "click depth ≤ 3 is a handbook heuristic, not enforcement-grade (§0); no handbook item",
  ),
  "Pages with only one internal link": ids("P3-12"),
  "Permanent redirects": ids("P3-08"),
  // WO-B28-002 #16: inclusion rule — a link to an image or file does no ranking harm.
  "Resources formatted as page links": skip(
    "link to an image / file: no SEO or GEO effect",
  ),
  "Links with no anchor text": ids("SUPP-01"),
  "Links with non-descriptive anchor text": ids("SUPP-01"),
  "External pages or resources with 403 HTTP status code": skip(
    "403 off-site = a bot or platform block, info only by design (ADR-031); P5-13 lists it as info",
  ),
  "Llms.txt has formatting issues": skip("handbook: no proven effect"),
  "Too much content": skip("no ranking evidence"),
  // WO-B28-002 #18: page age is not a defect; P3-17 checks that lastmod is truthful.
  "Outdated content": skip(
    "page age alone is not a defect (P3-17 checks lastmod truth)",
  ),
  "Low Semantic HTML usage": ids("P4-08"),
  "Content not optimized": skip("LLM-judged content checks; not comparable"),
};

const TRAFFIC =
  "cap note: needs traffic data (EP-7: no traffic data in REVIEW)";
const NOT_READ = "covered by fetch failure (pages not read)";

/**
 * Ahrefs Site Audit issue names → Handbook ids (WO-B28-001). Source: the
 * partial list in fork/runs/b28/ahrefs-issues.txt (help.ahrefs.com, 63 of
 * 170+). Same kinds as SEMRUSH_MAP.
 */
const AHREFS_MAP: Record<string, Mapping> = {
  "403 Forbidden": skip(
    "403 = a bot or platform block, not a broken page (WO-B28-002 #1: P3-08 leaves 403 / 429 out)",
  ),
  "Multiple title tags": ids("P4-01"),
  "H1 tag missing or empty": ids("P4-01"),
  "CSS file size too large": skip(
    "no ranking evidence for one file's size; page weight is P2-05 / P7-05",
  ),
  "CSS broken": ids("SUPP-20"),
  "Noindex page in sitemap": ids("P3-12"),
  "Title tag missing or empty": ids("P4-01"),
  "Canonical points to 4XX": ids("P3-04"),
  "Redirect loop": ids("P3-08"),
  "Redirected page has no incoming internal links": skip(
    "no ranking effect: an unlinked redirect costs nothing",
  ),
  "Self-referencing hreflang annotation missing": ids("P3-24"),
  "Timed out": skip(NOT_READ),
  "Page referenced for more than one language in hreflang": ids("P3-24"),
  "3xx redirect": skip(
    "info only: a redirect itself is correct; links to it are 'Page has links to redirect' (P3-08)",
  ),
  "Canonical points to redirect": ids("P3-04"),
  "Redirect chain": ids("P3-08", "P3-01"),
  "Page has nofollow incoming internal links only": ids("SUPP-27"),
  "JavaScript broken": ids("SUPP-20"),
  "Page from sitemap timed out": skip(NOT_READ),
  "3xx redirect in sitemap": ids("P3-12"),
  "Page has nofollow and dofollow incoming internal links": ids("SUPP-27"),
  "Page has no outgoing links": skip(
    "no handbook item: a page with no links out has no ranking effect the handbook names",
  ),
  "Page has links to redirect": ids("P3-08"),
  "Page has links to broken page": ids("P3-08"),
  "Page has broken JavaScript": ids("SUPP-20"),
  "Page has broken image": ids("SUPP-20"),
  "Orphan page": ids("P3-12"),
  "Non-canonical page in sitemap": ids("P3-12"),
  "Multiple meta description tags": ids("P4-01"),
  "Noindex page receives organic traffic": skip(TRAFFIC),
  "More than one page for same language in hreflang": ids("P3-24"),
  "Meta description tag missing or empty": ids("P4-03"),
  "Missing reciprocal hreflang (no return-tag)": ids("P3-24"),
  "Image broken": ids("SUPP-20"),
  "HTTPS page has internal links to HTTP": ids("SUPP-22"),
  "Hreflang to non-canonical": ids("P3-24"),
  "HTML lang attribute invalid": ids("SUPP-31"),
  "Hreflang to broken page": ids("P3-24"),
  "Hreflang annotation invalid": ids("P3-24"),
  "Hreflang and HTML lang mismatch": ids("P3-24"),
  "Duplicate pages without canonical": ids("P3-12"),
  "Double slash in URL": ids("P2-12"),
  "Canonical URL has no incoming internal links": ids("P3-12"),
  "5xx page in sitemap": ids("P3-12"),
  "404 page": ids("P3-08", "P3-12"),
  "Broken redirect": ids("P3-08"),
  "500 page": ids("P3-08", "P3-12"),
  "Canonical points to 5XX": ids("P3-04"),
  "4xx page receives organic traffic": skip(TRAFFIC),
  "403 page receives organic traffic": skip(TRAFFIC),
  "4xx page in sitemap": ids("P3-12"),
  "403 page in sitemap": ids("P3-12"),
  "3xx page receives organic traffic": skip(TRAFFIC),
  "302 redirect": ids("SUPP-25"),
  "Format of the following Sitemaps is invalid": ids("P3-12"),
  "Nofollow page": ids("SUPP-27"),
  "Canonical from HTTP to HTTPS": ids("P3-01"),
  "Non-canonical page specified as canonical one": ids("P3-04"),
  "5XX page": ids("P3-08", "P3-12"),
  "4XX page": ids("P3-08", "P3-12"),
  "Noindex page": skip(
    "by design (WO-B28-002 #2): an intentional noindex page is not listed; conflicts stay P3-14 / P3-12",
  ),
  "HTTPS to HTTP redirect": ids("P3-01"),
  "Canonical from HTTPS to HTTP": ids("P3-04", "P3-12"),
};

const SECURITY = ids("P8-01", "P8-05");
const SOCIAL = ids("P4-09", "SUPP-06");
const HEADING_ORDER = ids("P4-08");
const DUPLICATE_SHARE_TEXT = skip(
  "no ranking effect: share text repeated across pages; per-page meta descriptions are P4-01",
);

/**
 * Screaming Frog SEO Spider "Issue Name" (issues_overview_report.csv) →
 * Handbook ids (WO-B30-004). Source: the 33 names of the apexhm.com export
 * (Frog 23.1, 2026-11-29) and the chat's verified comparison; ids checked
 * against the checks that open them. Same kinds as SEMRUSH_MAP.
 */
const FROG_MAP: Record<string, Mapping> = {
  "Links: Pages With Empty Anchor Tags": ids("SUPP-01"),
  "Links: Internal Outlinks With No Anchor Text": ids("SUPP-01"),
  "H1: Missing": ids("P4-01"),
  "H1: Non-Sequential": HEADING_ORDER,
  "H2: Non-Sequential": HEADING_ORDER,
  "H2: Multiple": skip("several H2s on a page is normal structure"),
  "H2: Duplicate": skip("no ranking effect: a repeated H2 label"),
  "H2: Missing": skip(
    "an H2 is not required; heading order is P4-08, one H1 is P4-01",
  ),
  "Meta Description: Missing": ids("P4-03"),
  "Page Titles: Over 561 Pixels": ids("P4-01"),
  "Page Titles: Over 60 Characters": ids("P4-01"),
  "Social: Incomplete OG Tags": SOCIAL,
  "Social: Incomplete X Cards": SOCIAL,
  "Social: Duplicate OG Description": DUPLICATE_SHARE_TEXT,
  "Social: Duplicate X Card Description": DUPLICATE_SHARE_TEXT,
  "Images: Missing Size Attributes": ids("P7-02"),
  "Images: Missing Alt Text": ids("P8-04"),
  "Images: Missing Image Title": skip("no ranking effect"),
  "Images: Over 100 kB": skip(
    "the app's image-weight rule (P2-05) opens above 500 KB, or above 100 KB and 2× the markup's byte budget",
  ),
  "Response Codes: Internal Redirection (3xx)": ids("P3-08", "P3-01"),
  "Response Codes: Internal No Response": ids("SUPP-20", "P3-08"),
  "Content: Low Content Pages": skip(
    "word-count floor beyond thin-content (default skip, WO-B28-002)",
  ),
  "URL: Underscores": ids("P2-12"),
  "URL: Parameters": skip(
    "a query string is not a finding by itself; session ids are P2-12, facet combinations P3-22",
  ),
  "Security: Missing HSTS Header": SECURITY,
  "Security: Missing X-Content-Type-Options Header": SECURITY,
  "Security: Missing Secure Referrer-Policy Header": SECURITY,
  "Security: Missing X-Frame-Options Header": SECURITY,
  "Security: Missing Content-Security-Policy Header": SECURITY,
  "Security: Unsafe Cross-Origin Links": ids("P4-12"),
  "Directives: Noindex": skip(
    "intended blocks are not findings; conflicts are P3-14 / SUPP-27",
  ),
  "Directives: Nofollow": skip(
    "intended blocks are not findings; conflicts are P3-14 / SUPP-27",
  ),
  "Directives: NoODP": skip("obsolete directive: Google ignores NOODP"),
};

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const MAP_BY_KEY = new Map(
  [
    ...Object.entries(SEMRUSH_MAP),
    ...Object.entries(AHREFS_MAP),
    ...Object.entries(FROG_MAP),
  ].map(([k, v]) => [normalize(k), v] as const),
);

// ---------- comparison ----------

type ReportFinding = {
  code: string;
  title: string;
  itemIds?: string[];
  urls?: string[];
  evidence?: { url?: string }[];
};
export type HandbookReport = {
  findings?: ReportFinding[];
  additionalFindings?: ReportFinding[];
};

type ImportResult = {
  issues: (ExportIssue & { mapping: Mapping | null; caught?: boolean })[];
  /** Failing export issues with no Handbook item (unknown name or skip). */
  noHandbookItem: (ExportIssue & { reason: string })[];
  /** Failing export issues mapped to ids the report has no finding for. */
  handbookMissed: (ExportIssue & { ids: string[] })[];
  /** Report findings whose ids no failing export issue maps to. */
  handbookOnly: ReportFinding[];
  /**
   * Caught issues whose export page URLs (or their targets) appear in no
   * finding of the mapped items: the by-URL miss (M6 step 3).
   */
  urlMisses: (ExportIssue & { ids: string[]; missed: string[] })[];
};

/** host without www + path without trailing slash, for by-URL matching. */
function urlKey(u: string): string {
  try {
    const x = new URL(u);
    return `${x.host.replace(/^www\./, "")}${x.pathname.replace(/\/$/, "")}${x.search}`.toLowerCase();
  } catch {
    return u.toLowerCase();
  }
}

export function compareExport(
  issues: ExportIssue[],
  report?: HandbookReport,
): ImportResult {
  const found = report
    ? [...(report.findings ?? []), ...(report.additionalFindings ?? [])]
    : [];
  const foundIds = new Set(found.flatMap((f) => f.itemIds ?? []));
  const exportIds = new Set<string>();
  const result: ImportResult = {
    issues: [],
    noHandbookItem: [],
    handbookMissed: [],
    handbookOnly: [],
    urlMisses: [],
  };
  for (const issue of issues) {
    const mapping = MAP_BY_KEY.get(normalize(issue.name)) ?? null;
    const failing = issue.failed > 0;
    let caught: boolean | undefined;
    if (mapping && "ids" in mapping) {
      if (failing) mapping.ids.forEach((id) => exportIds.add(id));
      if (report && failing) {
        caught = mapping.ids.some((id) => foundIds.has(id));
        if (!caught) result.handbookMissed.push({ ...issue, ids: mapping.ids });
        else {
          const ids = mapping.ids;
          const covered = new Set(
            found
              .filter((f) => (f.itemIds ?? []).some((id) => ids.includes(id)))
              .flatMap((f) => [
                ...(f.urls ?? []),
                ...(f.evidence ?? []).flatMap((e) => (e.url ? [e.url] : [])),
              ])
              .map(urlKey),
          );
          const missed = issue.urls.filter(
            (u) =>
              !covered.has(urlKey(u)) &&
              !(issue.targets?.[u] ?? []).some((t) => covered.has(urlKey(t))),
          );
          if (missed.length > 0)
            result.urlMisses.push({ ...issue, ids, missed });
        }
      }
    } else if (failing) {
      const reason = !mapping
        ? "unknown check name: add it to SEMRUSH_MAP"
        : "skip" in mapping
          ? `skip: ${mapping.skip}`
          : `Site Audit only: ${mapping.siteAudit}`;
      result.noHandbookItem.push({ ...issue, reason });
    }
    result.issues.push({ ...issue, mapping, caught });
  }
  result.handbookOnly = found.filter(
    (f) => !(f.itemIds ?? []).some((id) => exportIds.has(id)),
  );
  return result;
}

export function renderMarkdown(
  source: string,
  result: ImportResult,
  reportPath?: string,
): string {
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const failing = result.issues.filter((i) => i.failed > 0);
  const lines = [
    `# External audit import — ${source}`,
    "",
    `Report: ${reportPath ?? "none (mapping only)"} · issues ${result.issues.length} · failing ${failing.length}`,
    "",
    "## Failing export issues",
    "",
    "| Issue | Failed | Handbook | Caught |",
    "| --- | --- | --- | --- |",
    ...failing.map((i) => {
      const m = i.mapping;
      const target = !m
        ? "unmapped"
        : "ids" in m
          ? m.ids.join(", ")
          : "skip" in m
            ? `skip (${m.skip})`
            : `Site Audit (${m.siteAudit})`;
      const caught = i.caught === undefined ? "—" : i.caught ? "yes" : "no";
      return `| ${cell(i.name)} | ${i.failed} | ${cell(target)} | ${caught} |`;
    }),
    "",
    "## Misses: export issue, no Handbook item",
    "",
    ...(result.noHandbookItem.length
      ? result.noHandbookItem.map(
          (i) => `- ${i.name} (${i.failed}) — ${i.reason}`,
        )
      : ["- none"]),
    "",
    "## Misses: Handbook item exists, no finding in the report",
    "",
    ...(reportPath
      ? result.handbookMissed.length
        ? result.handbookMissed.map(
            (i) =>
              `- ${i.name} (${i.failed}) → ${i.ids.join(", ")}${i.urls.length ? ` · e.g. ${i.urls.slice(0, 3).join(", ")}` : ""}`,
          )
        : ["- none"]
      : ["- (no report given)"]),
    "",
    "## Misses by URL: issue caught, page not in a mapped finding",
    "",
    ...(reportPath
      ? result.urlMisses.length
        ? result.urlMisses.map(
            (i) =>
              `- ${i.name} (${i.missed.length} of ${i.urls.length} URLs) → ${i.ids.join(", ")} · ${i.missed.slice(0, 5).join(", ")}`,
          )
        : ["- none"]
      : ["- (no report given)"]),
    "",
    "## Handbook findings with no export issue",
    "",
    ...(reportPath
      ? result.handbookOnly.length
        ? result.handbookOnly.map(
            (f) => `- ${f.code} ${f.title} (${(f.itemIds ?? []).join(", ")})`,
          )
        : ["- none"]
      : ["- (no report given)"]),
    "",
  ];
  return lines.join("\n");
}
