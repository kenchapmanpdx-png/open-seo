import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createHandbookJudge } from "./model";

const pages = [{ url: "https://a.test/", text: "We run races." }];

/** One OpenAI-style chat completion answering a pass verdict. */
const completion = () =>
  new Response(
    JSON.stringify({
      id: "c1",
      object: "chat.completion",
      created: 0,
      model: "m",
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: {
            role: "assistant",
            content: JSON.stringify({
              verdict: "pass",
              quotes: [],
              confidence: 0.9,
              rationale: "ok",
            }),
          },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    }),
    { headers: { "content-type": "application/json" } },
  );

async function judgeModel(baseURL: string | undefined, modelId?: string) {
  const bodies: string[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init?: RequestInit) => {
    bodies.push(typeof init?.body === "string" ? init.body : "");
    return completion();
  });
  const judge = createHandbookJudge({
    access: { apiKey: "k", baseURL },
    modelId,
    budgetUsd: () => 1,
    log: async () => {},
  });
  await judge({ itemId: "P5-04", rubricId: "superlatives-acronyms", pages });
  return z.object({ model: z.string() }).parse(JSON.parse(bodies[0])).model;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("judge model id follows the API base URL (WO-B31-005)", () => {
  it("sends the Anthropic id to api.anthropic.com when no model is set", async () => {
    expect(await judgeModel("https://api.anthropic.com/v1")).toBe(
      "claude-sonnet-5-5",
    );
  });

  it("sends the OpenRouter id to OpenRouter for an Anthropic-style env id", async () => {
    expect(await judgeModel(undefined, "claude-haiku-5-5")).toBe(
      "anthropic/claude-haiku-5.5",
    );
  });
});
