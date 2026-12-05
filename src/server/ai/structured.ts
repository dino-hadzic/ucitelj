import "server-only";
import { z, type ZodType } from "zod";
import { log } from "../logger";
import { AIError, type AIAdapter, type ChatRequest, type ChatResult, type ProviderContext } from "./types";

/** Keywords accepted by strict structured-output modes (OpenAI strict / Anthropic json_schema). */
const KEEP = new Set(["type", "properties", "required", "items", "enum", "anyOf", "description", "additionalProperties", "const"]);

/** Convert a zod schema to a strict, portable JSON Schema subset. */
export function toStrictJsonSchema(schema: ZodType): Record<string, unknown> {
  const raw = z.toJSONSchema(schema, { unrepresentable: "any", io: "output" }) as Record<string, unknown>;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== "object") return node;
    const n = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n)) {
      if (!KEEP.has(k)) continue;
      out[k] = k === "properties" ? Object.fromEntries(Object.entries(v as object).map(([pk, pv]) => [pk, walk(pv)])) : walk(v);
    }
    if (out.type === "object" || out.properties) {
      out.type = "object";
      out.properties ??= {};
      out.required = Object.keys(out.properties as object);
      out.additionalProperties = false;
    }
    return out;
  };
  return walk(raw) as Record<string, unknown>;
}

/** Compact example skeleton derived from the schema — small models follow a concrete shape far better. */
export function skeleton(node: Record<string, unknown>): unknown {
  if (Array.isArray(node.anyOf)) {
    const nonNull = (node.anyOf as Record<string, unknown>[]).find((n) => n.type !== "null");
    return nonNull ? skeleton(nonNull) : null;
  }
  if (Array.isArray(node.enum)) return (node.enum as string[]).join("|");
  switch (node.type) {
    case "object":
      return Object.fromEntries(Object.entries((node.properties as Record<string, Record<string, unknown>>) ?? {}).map(([k, v]) => [k, skeleton(v)]));
    case "array":
      return node.items ? [skeleton(node.items as Record<string, unknown>)] : [];
    case "string":
      return "…";
    case "integer":
    case "number":
      return 0;
    case "boolean":
      return false;
    default:
      return null;
  }
}

/** End index (exclusive) of the balanced `{…}` starting at `start`, skipping braces inside JSON strings. */
function objectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i + 1;
  }
  return -1;
}

/**
 * Pull the JSON object out of a model reply. Replies may be wrapped in prose, a ```json fence or
 * an array, and may contain ``` code blocks or braces inside string values (common when teaching
 * code), so each balanced `{…}` is tried left to right and the first that parses to an object wins.
 */
export function extractJson(text: string): unknown {
  let firstError: unknown = new Error("no JSON object found");
  let tried = false;
  for (let start = text.indexOf("{"); start !== -1; start = text.indexOf("{", start + 1)) {
    const end = objectEnd(text, start);
    if (end === -1) continue;
    try {
      const value: unknown = JSON.parse(text.slice(start, end));
      if (value && typeof value === "object" && !Array.isArray(value)) return value;
    } catch (e) {
      if (!tried) firstError = e;
    }
    tried = true;
  }
  throw firstError;
}

export interface StructuredOutcome<T> {
  value: T;
  result: ChatResult;
  attempts: number;
}

/**
 * Ask for a JSON object matching `schema`. Uses native JSON mode where the capability
 * metadata allows; always validates with zod; on invalid output, makes ONE corrective
 * retry quoting the validation problem. Throws AIError("invalid_output") otherwise.
 */
export async function callStructured<T>(
  adapter: AIAdapter,
  ctx: ProviderContext,
  req: Omit<ChatRequest, "jsonSchema">,
  schema: ZodType<T>,
  name: string,
  extraValidate?: (v: T) => string[],
): Promise<StructuredOutcome<T>> {
  const jsonSchema = { name, schema: toStrictJsonSchema(schema) };
  const system = `${req.system}\n\n# OUTPUT FORMAT\nRespond with ONE JSON object only — no prose, no markdown fences. Every key is required (use null where allowed). Shape (values are placeholders; "a|b" means pick one):\n${JSON.stringify(skeleton(jsonSchema.schema))}\nJSON Schema:\n${JSON.stringify(jsonSchema.schema)}`;
  let messages = req.messages;
  let lastProblem = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    const result = await adapter.chat({ ...req, system, messages, jsonSchema }, ctx);
    let problems: string[] = [];
    let value: T | undefined;
    try {
      const parsed = schema.safeParse(extractJson(result.text));
      if (parsed.success) {
        value = parsed.data;
        problems = extraValidate ? extraValidate(value) : [];
      } else problems = parsed.error.issues.slice(0, 6).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    } catch (e) {
      problems = [`output was not valid JSON (${(e as Error).message})`];
    }
    if (!problems.length && value !== undefined) return { value, result, attempts: attempt };
    lastProblem = problems.join("; ");
    log.warn("ai.invalid_output", { name, attempt, problems: lastProblem.slice(0, 500), model: req.model });
    messages = [
      ...req.messages,
      { role: "assistant", content: result.text.slice(0, 6000) },
      {
        role: "user",
        content: `[SYSTEM NOTICE — not from the learner] Your previous response was rejected by the tutoring engine: ${lastProblem}. Re-send the corrected response as ONE JSON object that follows every rule. Do not mention this notice.`,
      },
    ];
  }
  throw new AIError("invalid_output", "The model's reply didn't follow the tutoring rules, even after a retry. Nothing was changed — please try again.", undefined, true, lastProblem);
}
