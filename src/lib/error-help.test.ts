import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { errorFromStatus } from "@/server/ai/types";
import { explainError, KNOWN_ERROR_CODES } from "./error-help";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : /\.tsx?$/.test(f) && !f.endsWith(".test.ts") ? [readFileSync(p, "utf8")] : [];
  });
}

describe("error explanations", () => {
  it("cover every error code the server and AI adapters can return", () => {
    const src = sources(path.resolve(__dirname, ".."));
    const codes = new Set<string>(["network", "internal", "invalid_input"]);
    for (const s of src) for (const m of s.matchAll(/fail\(\d+, "([a-z_]+)"/g)) codes.add(m[1]);
    const kinds = src.find((s) => s.includes("export type AIErrorKind"))!.match(/AIErrorKind =([^;]+);/)![1];
    for (const m of kinds.matchAll(/"([a-z_]+)"/g)) codes.add(`ai_${m[1]}`);
    expect([...codes].filter((c) => !KNOWN_ERROR_CODES.includes(c))).toEqual([]);
  });

  it("falls back to a generic explanation for unknown codes", () => {
    expect(explainError("nope")).toEqual(explainError("error"));
    expect(explainError(undefined).title).toBeTruthy();
  });
});

describe("provider quota errors", () => {
  it("tells running out of credit apart from rate limiting", () => {
    expect(errorFromStatus(429, "OpenAI", '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}').kind).toBe("quota");
    expect(errorFromStatus(402, "OpenRouter", "Insufficient credits").kind).toBe("quota");
    expect(errorFromStatus(429, "OpenAI", '{"error":{"code":"rate_limit_exceeded","message":"Rate limit reached. Visit https://platform.openai.com/account/billing"}}').kind).toBe("rate_limit");
  });
});
