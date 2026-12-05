import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { AIAdapter } from "../types";
import { AIError, isQuotaError } from "../types";

/**
 * Anthropic Messages API via the official SDK.
 * Structured output uses `output_config.format` (JSON schema) — forced tool_choice is
 * rejected by the newest models, so it is not used. No temperature/thinking parameters are
 * sent (current models reject sampling params and manage thinking adaptively).
 */
function client(apiKey: string | null, baseUrl: string, timeoutMs: number) {
  if (!apiKey) throw new AIError("config", "An Anthropic API key is required.");
  return new Anthropic({ apiKey, baseURL: baseUrl, timeout: timeoutMs, maxRetries: 1 });
}

function mapError(e: unknown): never {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    throw new AIError("auth", "Anthropic rejected the API key.", e.status);
  if (e instanceof Anthropic.NotFoundError) throw new AIError("not_found", "Anthropic could not find that model.", 404);
  if (e instanceof Anthropic.APIError && isQuotaError(e.status, e.message))
    throw new AIError("quota", "Anthropic says this account has no credit left.", e.status, false, e.message.slice(0, 300));
  if (e instanceof Anthropic.RateLimitError) throw new AIError("rate_limit", "Anthropic is rate-limiting requests. Try again shortly.", 429, true);
  if (e instanceof Anthropic.BadRequestError) throw new AIError("bad_request", "Anthropic rejected the request.", 400, false, e.message.slice(0, 300));
  if (e instanceof Anthropic.APIConnectionTimeoutError) throw new AIError("timeout", "Anthropic did not respond in time.", undefined, true);
  if (e instanceof Anthropic.APIConnectionError) throw new AIError("network", "Could not reach Anthropic.", undefined, true);
  if (e instanceof Anthropic.APIError) throw new AIError("server", `Anthropic returned an error (HTTP ${e.status}).`, e.status, (e.status ?? 500) >= 500);
  throw e;
}

export const anthropicAdapter: AIAdapter = {
  async chat(req, ctx) {
    const started = Date.now();
    const c = client(ctx.apiKey, ctx.baseUrl, ctx.timeoutMs);
    try {
      const res = await c.messages.create(
        {
          model: req.model,
          max_tokens: req.maxTokens ?? 16000,
          system: req.system,
          messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
          ...(req.jsonSchema && ctx.capabilities.jsonMode === "schema"
            ? { output_config: { format: { type: "json_schema" as const, schema: req.jsonSchema.schema } } }
            : {}),
        },
        { signal: req.signal },
      );
      if (res.stop_reason === "refusal") throw new AIError("refused", "The model declined to respond to this message.");
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      if (!text) throw new AIError("invalid_output", "The model returned an empty response.", undefined, true);
      return {
        text,
        finishReason: res.stop_reason ?? undefined,
        usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens },
        latencyMs: Date.now() - started,
      };
    } catch (e) {
      if (e instanceof AIError) throw e;
      mapError(e);
    }
  },

  async listModels(ctx) {
    const c = client(ctx.apiKey, ctx.baseUrl, Math.min(ctx.timeoutMs, 20_000));
    try {
      const out: { id: string; label?: string }[] = [];
      for await (const m of c.models.list()) out.push({ id: m.id, label: m.display_name });
      return out;
    } catch (e) {
      mapError(e);
    }
  },
};
