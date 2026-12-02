import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  compareExport,
  issuesFromRows,
  readCsv,
  readXlsx,
} from "./external-audit";
import { REGISTRY } from "../../../src/server/features/handbook/registry";
import { SUPP_REGISTRY } from "../../../src/server/features/handbook/registry-supp";

// Minimal zip writer (deflate) — enough for the reader under test.
function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

describe("external audit import", () => {
  it("reads a Semrush issues sheet and lists misses both ways", () => {
    const xlsx = zip({
      "xl/sharedStrings.xml":
        "<sst><si><t>Issue</t></si><si><t>Failed</t></si><si><t>Broken internal images</t></si><si><t>Malformed links</t></si><si><t>Frames used</t></si><si><t>Brand new check</t></si></sst>",
      "xl/worksheets/sheet1.xml":
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>64</v></c></row>' +
        '<row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3"><v>2</v></c></row>' +
        '<row r="4"><c r="A4" t="s"><v>4</v></c><c r="B4"><v>1</v></c></row>' +
        '<row r="5"><c r="A5" t="s"><v>5</v></c><c r="B5"><v>3</v></c></row></sheetData></worksheet>',
    });
    const [sheet] = readXlsx(xlsx);
    const issues = issuesFromRows(sheet.rows);
    expect(issues.map((i) => [i.name, i.failed])).toEqual([
      ["Broken internal images", 64],
      ["Malformed links", 2],
      ["Frames used", 1],
      ["Brand new check", 3],
    ]);

    const result = compareExport(issues, {
      findings: [
        { code: "F01", title: "Duplicate titles", itemIds: ["P4-01"] },
      ],
      additionalFindings: [
        { code: "F15", title: "Image returns an error", itemIds: ["SUPP-20"] },
      ],
    });
    expect(result.handbookMissed.map((i) => i.name)).toEqual([
      "Malformed links",
    ]);
    expect(result.noHandbookItem.map((i) => i.reason)).toEqual([
      "skip: rare",
      "unknown check name: add it to SEMRUSH_MAP",
    ]);
    expect(result.handbookOnly.map((f) => f.code)).toEqual(["F01"]);
  });

  it("lists pages a caught issue names that no mapped finding covers", () => {
    const issues = issuesFromRows(
      readCsv(
        "Issue,Page URL,Target URL\n" +
          "Missing h1,https://www.a.test/x/,\n" +
          "Missing h1,https://www.a.test/y,\n" +
          "Orphaned sitemap pages,https://www.a.test/sitemap.xml,https://www.a.test/o\n",
      ),
    );
    const result = compareExport(issues, {
      findings: [
        {
          code: "F01",
          title: "Not exactly one H1",
          itemIds: ["P4-01"],
          urls: ["https://a.test/x"],
        },
        {
          code: "F02",
          title: "Orphans",
          itemIds: ["P3-12"],
          urls: ["https://a.test/o"],
        },
      ],
    });
    expect(result.urlMisses.map((i) => [i.name, i.missed])).toEqual([
      ["Missing h1", ["https://www.a.test/y"]],
    ]);
  });

  it("reads a wide pages export (one column per issue) from CSV", () => {
    const rows = readCsv(
      'Page URL,Missing h1,"Doctype not declared"\r\nhttps://a.test/,1,0\r\nhttps://a.test/b/,,1\r\n',
    );
    expect(issuesFromRows(rows)).toEqual([
      { name: "Missing h1", failed: 1, urls: ["https://a.test/"] },
      { name: "Doctype not declared", failed: 1, urls: ["https://a.test/b/"] },
    ]);
  });
});

describe("Semrush issue catalog (WO-B28-001)", () => {
  // developer.semrush.com/api/v3/projects/site-audit/ "Issue IDs", 97 rows.
  const catalog = readFileSync(
    new URL("./semrush-issue-ids.tsv", import.meta.url),
    "utf8",
  )
    .trim()
    .split("\n")
    .map((line) => line.split("\t")[1]);

  it("maps every listed Semrush issue title", () => {
    expect(catalog).toHaveLength(97);
    const { noHandbookItem } = compareExport(
      catalog.map((name) => ({ name, failed: 1, urls: [] })),
    );
    expect(
      noHandbookItem.filter((i) => i.reason.startsWith("unknown")),
    ).toEqual([]);
  });

  // WO-B28-001: a "Site Audit only" row never reaches the novice fix list,
  // so after WO-B28-002 every row is a handbook item or a skip with a reason.
  it("leaves no row to the upstream Site Audit only", () => {
    const { noHandbookItem } = compareExport(
      catalog.map((name) => ({ name, failed: 1, urls: [] })),
    );
    expect(
      noHandbookItem.filter((i) => i.reason.startsWith("Site Audit only: ")),
    ).toEqual([]);
  });
});

describe("Screaming Frog issues overview (WO-B30-004)", () => {
  // Header and 5 rows of a Frog 23.1 `issues_overview_report.csv` (issue
  // names and counts only; descriptions blanked).
  const sample = readFileSync(
    new URL(
      "../../fixtures/frog/issues_overview_report.sample.csv",
      import.meta.url,
    ),
    "utf8",
  );

  it("reads the URLs column as the count and lists misses both ways", () => {
    const issues = issuesFromRows(readCsv(sample));
    expect(issues.map((i) => [i.name, i.failed])).toEqual([
      ["H1: Missing", 19],
      ["Meta Description: Missing", 17],
      ["Directives: NoODP", 12],
      ["Security: Unsafe Cross-Origin Links", 39],
      ["Images: Missing Size Attributes", 0],
    ]);
    const result = compareExport(issues, {
      findings: [
        { code: "F01", title: "Not exactly one H1", itemIds: ["P4-01"] },
        { code: "F02", title: "Doctype", itemIds: ["SUPP-26"] },
      ],
    });
    expect(result.handbookMissed.map((i) => i.name)).toEqual([
      "Meta Description: Missing",
      "Security: Unsafe Cross-Origin Links",
    ]);
    expect(result.noHandbookItem.map((i) => i.reason)).toEqual([
      "skip: obsolete directive: Google ignores NOODP",
    ]);
    expect(result.handbookOnly.map((f) => f.code)).toEqual(["F02"]);
  });

  // The 33 issue names of the apexhm.com export (2026-11-29).
  const FROG_NAMES = [
    "Security: Unsafe Cross-Origin Links",
    "Security: Missing Content-Security-Policy Header",
    "Social: Duplicate OG Description",
    "Security: Missing X-Frame-Options Header",
    "Meta Description: Missing",
    "Directives: NoODP",
    "H2: Duplicate",
    "Response Codes: Internal No Response",
    "Security: Missing X-Content-Type-Options Header",
    "Links: Internal Outlinks With No Anchor Text",
    "Social: Duplicate X Card Description",
    "URL: Parameters",
    "Social: Incomplete X Cards",
    "Images: Missing Size Attributes",
    "Images: Over 100 kB",
    "H2: Non-Sequential",
    "Images: Missing Image Title",
    "Directives: Noindex",
    "Social: Incomplete OG Tags",
    "Response Codes: Internal Redirection (3xx)",
    "Security: Missing Secure Referrer-Policy Header",
    "Page Titles: Over 60 Characters",
    "H2: Missing",
    "Security: Missing HSTS Header",
    "H1: Missing",
    "Page Titles: Over 561 Pixels",
    "URL: Underscores",
    "H1: Non-Sequential",
    "Images: Missing Alt Text",
    "H2: Multiple",
    "Links: Pages With Empty Anchor Tags",
    "Directives: Nofollow",
    "Content: Low Content Pages",
  ];

  it("maps every issue name seen, to ids the registry has", () => {
    expect(FROG_NAMES).toHaveLength(33);
    const { issues, noHandbookItem } = compareExport(
      FROG_NAMES.map((name) => ({ name, failed: 1, urls: [] })),
    );
    expect(
      noHandbookItem.filter((i) => i.reason.startsWith("unknown")),
    ).toEqual([]);
    const known = new Set([
      ...REGISTRY.map((e) => e.id),
      ...SUPP_REGISTRY.map((e) => e.id),
    ]);
    const unknownIds = issues.flatMap((i) =>
      i.mapping && "ids" in i.mapping
        ? i.mapping.ids.filter((id) => !known.has(id))
        : [],
    );
    expect(unknownIds).toEqual([]);
  });
});
