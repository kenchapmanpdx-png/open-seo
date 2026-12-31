// Findings per rule of two Handbook runs, side by side (B33 exit).
// Read-only; never prints the connection string.
//   pnpm exec tsx fork/scripts/run-compare.ts <runA> <runB>
// A run is given by its id or an id prefix (`hb-12bb77d0`).
import postgres from "postgres";

const [a, b] = process.argv.slice(2);
if (!a || !b || ![a, b].every((r) => /^[\w-]+$/.test(r))) {
  console.error("usage: tsx fork/scripts/run-compare.ts <runA> <runB>");
  process.exit(2);
}
if (!process.env.POSTGRES_DATABASE_URL && !process.env.SUPABASE_DB_URL)
  process.loadEnvFile(".env.local");
const url = process.env.POSTGRES_DATABASE_URL ?? process.env.SUPABASE_DB_URL;
if (!url) process.exit(2);
const sql = postgres(url, { max: 1, onnotice: () => {} });

type Row = { item: string; severity: string; urls: number };
async function rules(prefix: string): Promise<Map<string, string>> {
  const rows = await sql<Row[]>`
    select i.item_id as item, f.severity,
      (select count(*)::int from handbook_finding_url u where u.finding_id = f.id) as urls
    from handbook_finding f join handbook_finding_item i on i.finding_id = f.id
    where f.run_id like ${prefix + "%"}`;
  const out = new Map<string, string[]>();
  for (const r of rows)
    out.set(r.item, [...(out.get(r.item) ?? []), `${r.severity}×${r.urls}`]);
  return new Map([...out].map(([k, v]) => [k, v.sort().join(" ")]));
}

try {
  const [ra, rb] = [await rules(a), await rules(b)];
  const items = [...new Set([...ra.keys(), ...rb.keys()])].sort();
  let same = 0;
  for (const item of items) {
    const x = ra.get(item) ?? "—";
    const y = rb.get(item) ?? "—";
    if (x === y) same++;
    console.log(
      `${x === y ? " " : "≠"} ${item.padEnd(10)} ${x.padEnd(24)} ${y}`,
    );
  }
  console.log(
    `rules ${items.length} · same ${same} · different ${items.length - same}`,
  );
} finally {
  await sql.end();
}
