// Download one run's stored raw HTML into a rederive.ts input dir
// (index.tsv: status \t file \t url). Reads SUPABASE_URL /
// SUPABASE_SERVICE_ROLE_KEY and the DB URL from .env.local (never printed).
//
//   pnpm exec tsx fork/scripts/raw-dl.mts <run-id> <out-dir> [url-like]
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { gzipSync } from "node:zlib";
import postgres from "postgres";
import { createSupabaseEvidenceStore } from "@/server/features/handbook/engine/supabase-evidence-store";

const [runId, out, like = "%"] = process.argv.slice(2);
if (!runId || !out) {
  console.error("usage: raw-dl.mts <run-id> <out-dir> [url-like]");
  process.exit(2);
}
if (!process.env.SUPABASE_URL) process.loadEnvFile(".env.local");
const dbUrl = process.env.SUPABASE_DB_URL ?? process.env.DATABASE_URL;
const url = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!dbUrl || !url || !serviceRoleKey) {
  console.error("missing DB or storage settings in .env.local");
  process.exit(2);
}
const sql = postgres(dbUrl, { max: 1, prepare: false });
const rows = await sql<{ url: string; status: number; raw_key: string }[]>`
  select url, status, raw_key from handbook_page_snapshot
  where run_id = ${runId} and raw_key is not null and url like ${like}`;
await sql.end();
const store = createSupabaseEvidenceStore({ url, serviceRoleKey });
mkdirSync(out, { recursive: true });
const index: string[] = [];
let missing = 0;
for (const r of rows) {
  const bytes = await store.get(r.raw_key);
  if (!bytes) {
    missing += 1;
    continue;
  }
  const file = `${basename(r.raw_key)}.gz`;
  writeFileSync(join(out, file), gzipSync(bytes));
  index.push(`${r.status}\t${file}\t${r.url}`);
}
writeFileSync(join(out, "index.tsv"), `${index.join("\n")}\n`);
console.log(`${index.length} pages saved, ${missing} missing → ${out}`);
