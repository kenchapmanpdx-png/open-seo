/**
 * WO-B31-004: do AI verdicts repeat on unchanged evidence? Judges the stored
 * eval cases of one site (fork/evals/cases/<site>-*.json) `--passes` times
 * with no verdict cache and counts flips (a case whose verdict differs
 * between passes). Spend is printed; keys never are. Temperature 0 was
 * probed on 2026-12-08 and refused by claude-sonnet-5-5 on the Anthropic
 * endpoint ("`temperature` is deprecated for this model"), so the judge sends
 * the provider default.
 *
 *   pnpm exec tsx fork/scripts/judge-flips.ts [--site why] [--passes 2]
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { JudgeInput } from "@/server/features/handbook/contracts/llm";
import type { LlmCallLog } from "@/server/features/handbook/llm/judge";
import {
  createHandbookJudge,
  HANDBOOK_LLM_MODEL_ENV,
} from "@/server/features/handbook/llm/model";

const { values } = parseArgs({
  options: {
    site: { type: "string", default: "why" },
    passes: { type: "string", default: "2" },
  },
});

try {
  process.loadEnvFile(".env.local");
} catch {
  // reported below
}
const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey) throw new Error("needs OPENROUTER_API_KEY in .env.local");

const dir = "fork/evals/cases";
const cases = readdirSync(dir)
  .filter((f) => f.startsWith(`${values.site}-`) && f.endsWith(".json"))
  .map((f) => {
    const text = readFileSync(join(dir, f), "utf8");
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- files written by llm-eval.ts build
    const c = JSON.parse(text) as { id: string; input: JudgeInput };
    return { id: c.id, input: c.input, size: text.length };
  })
  .sort((a, b) => a.size - b.size);

const calls: LlmCallLog[] = [];
const judge = createHandbookJudge({
  access: { apiKey, baseURL: process.env.OPENROUTER_BASE_URL },
  modelId: process.env[HANDBOOK_LLM_MODEL_ENV],
  budgetUsd: () => 0.5,
  log: async (call) => {
    calls.push(call);
  },
});

const spent = () => calls.reduce((sum, c) => sum + c.costUsd, 0);
const passes = Number(values.passes);

const verdicts = new Map<string, string[]>();
for (let pass = 0; pass < passes; pass++) {
  for (const c of cases) {
    let verdict: string;
    try {
      const r = await judge(c.input);
      verdict = r.verdict;
    } catch (error) {
      verdict = `error: ${String(error).replace(/\s+/g, " ").slice(0, 200)}`;
    }
    verdicts.set(c.id, [...(verdicts.get(c.id) ?? []), verdict]);
  }
}

console.log(
  `model ${calls[0]?.model ?? "?"} · ${cases.length} case(s) × ${passes} pass(es)`,
);
let flips = 0;
for (const [id, list] of verdicts) {
  const flipped = new Set(list).size > 1;
  if (flipped) flips += 1;
  console.log(`${flipped ? "FLIP" : "same"} ${id}: ${list.join(" → ")}`);
}
console.log(`flips ${flips} / ${verdicts.size} · spent $${spent().toFixed(3)}`);
