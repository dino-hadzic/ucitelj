import "server-only";
import type { AIAdapter, ChatRequest, ProviderContext } from "../types";
import { AIError, errorFromStatus } from "../types";
import { redact } from "../../logger";
import { fetchJson } from "./http";

/**
 * OpenAI Chat Completions protocol. Covers OpenAI and the many providers that implement
 * the same wire format. Feature differences are driven by capability metadata, and a
 * provider that rejects `response_format` is retried once without it.
 */
const noJsonMode = new Set<string>(); // baseUrl|model combos that rejected response_format

/** Smallest reply budget worth retrying with; tutoring JSON replies rarely need more. */
const MIN_AFFORDABLE_TOKENS = 1500;

/** OpenRouter reserves credit for the full max_tokens and answers 402 "… requested up to X tokens, but can only afford Y". */
export function affordableTokens(detail = ""): { requested: number; afford: number } | null {
  const m = detail.match(/requested up to (\d+) tokens?, but can only afford (\d+)/i);
  return m ? { requested: Number(m[1]), afford: Number(m[2]) } : null;
}

type OAIResponse = {
  error?: { code?: number | string; message?: string };
  choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

export const openAICompatible: AIAdapter = {
  async chat(req: ChatRequest, ctx: ProviderContext) {
    const started = Date.now();
    const key = `${ctx.baseUrl}|${req.model}`;
    const wantJson = !!req.jsonSchema && ctx.capabilities.jsonMode !== "none" && !noJsonMode.has(key);
    let maxTokens = req.maxTokens ?? 2000;
    const body = (withFormat: boolean) => ({
      model: req.model,
      messages: [{ role: "system", content: req.system }, ...req.messages],
      max_tokens: maxTokens,
      stream: false,
      ...(withFormat && req.jsonSchema
        ? ctx.capabilities.jsonMode === "schema"
          ? { response_format: { type: "json_schema", json_schema: { name: req.jsonSchema.name, schema: req.jsonSchema.schema, strict: true } } }
          : { response_format: { type: "json_object" } }
        : {}),
    });
    const post = (withFormat: boolean) =>
      fetchJson(`${ctx.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(ctx.apiKey ? { authorization: `Bearer ${ctx.apiKey}` } : {}),
          ...ctx.extraHeaders,
        },
        body: JSON.stringify(body(withFormat)),
        timeoutMs: ctx.timeoutMs,
        label: "The AI provider",
        signal: req.signal,
      }).then((res) => {
        // OpenRouter reports failures that happen after the 200 headers as an error object in the body.
        const data = (res.json ?? {}) as OAIResponse;
        if (data.error && !data.choices?.length) {
          const code = Number(data.error.code);
          throw errorFromStatus(code >= 400 && code < 600 ? code : 502, "The AI provider", String(redact(data.error.message ?? "")).slice(0, 500));
        }
        return res;
      });
    const send = async (withFormat: boolean) => {
      try {
        return await post(withFormat);
      } catch (e) {
        const budget = e instanceof AIError && e.kind === "quota" ? affordableTokens(e.detail) : null;
        if (!budget) throw e;
        if (budget.afford < MIN_AFFORDABLE_TOKENS || budget.afford >= maxTokens)
          throw new AIError("quota", `The AI provider's remaining credit only covers a reply of about ${budget.afford} tokens; this step needs up to ${budget.requested}. Add credit to continue.`, (e as AIError).status, false, (e as AIError).detail);
        maxTokens = budget.afford;
        return post(withFormat);
      }
    };
    let res;
    try {
      res = await send(wantJson);
    } catch (e) {
      if (wantJson && e instanceof AIError && e.kind === "bad_request") {
        noJsonMode.add(key);
        res = await send(false);
      } else throw e;
    }
    const data = (res.json ?? {}) as OAIResponse;
    const choice = data.choices?.[0];
    if (choice?.message?.refusal) throw new AIError("refused", "The model declined to respond to this message.");
    const text = choice?.message?.content ?? "";
    if (!text) throw new AIError("invalid_output", "The model returned an empty response.", undefined, true);
    return {
      text,
      finishReason: choice?.finish_reason,
      usage: { inputTokens: data.usage?.prompt_tokens, outputTokens: data.usage?.completion_tokens },
      latencyMs: Date.now() - started,
    };
  },

  async listModels(ctx) {
    const res = await fetchJson(`${ctx.baseUrl.replace(/\/$/, "")}/models`, {
      headers: { ...(ctx.apiKey ? { authorization: `Bearer ${ctx.apiKey}` } : {}), ...ctx.extraHeaders },
      timeoutMs: Math.min(ctx.timeoutMs, 20_000),
      label: "The AI provider",
    });
    const data = res.json as { data?: { id: string; name?: string }[] };
    return (data.data ?? []).map((m) => ({ id: m.id, label: m.name })).sort((a, b) => a.id.localeCompare(b.id));
  },
};
