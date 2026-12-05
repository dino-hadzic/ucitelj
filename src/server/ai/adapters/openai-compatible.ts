import "server-only";
import type { AIAdapter, ChatRequest, ProviderContext } from "../types";
import { AIError } from "../types";
import { fetchJson } from "./http";

/**
 * OpenAI Chat Completions protocol. Covers OpenAI and the many providers that implement
 * the same wire format. Feature differences are driven by capability metadata, and a
 * provider that rejects `response_format` is retried once without it.
 */
const noJsonMode = new Set<string>(); // baseUrl|model combos that rejected response_format

type OAIResponse = {
  choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

export const openAICompatible: AIAdapter = {
  async chat(req: ChatRequest, ctx: ProviderContext) {
    const started = Date.now();
    const key = `${ctx.baseUrl}|${req.model}`;
    const wantJson = !!req.jsonSchema && ctx.capabilities.jsonMode !== "none" && !noJsonMode.has(key);
    const body = (withFormat: boolean) => ({
      model: req.model,
      messages: [{ role: "system", content: req.system }, ...req.messages],
      max_tokens: req.maxTokens ?? 2000,
      stream: false,
      ...(withFormat && req.jsonSchema
        ? ctx.capabilities.jsonMode === "schema"
          ? { response_format: { type: "json_schema", json_schema: { name: req.jsonSchema.name, schema: req.jsonSchema.schema, strict: true } } }
          : { response_format: { type: "json_object" } }
        : {}),
    });
    const send = (withFormat: boolean) =>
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
      });
    let res;
    try {
      res = await send(wantJson);
    } catch (e) {
      if (wantJson && e instanceof AIError && e.kind === "bad_request") {
        noJsonMode.add(key);
        res = await send(false);
      } else throw e;
    }
    const data = res.json as OAIResponse;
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
