import "server-only";
import type { AIAdapter } from "../types";
import { AIError } from "../types";
import { fetchJson } from "./http";

/**
 * Google Gemini (Generative Language API, generateContent).
 * JSON mode via `responseMimeType: application/json`; the schema itself is enforced by our
 * validator (Gemini's responseSchema dialect differs from JSON Schema).
 */
type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
};

export const geminiAdapter: AIAdapter = {
  async chat(req, ctx) {
    if (!ctx.apiKey) throw new AIError("config", "A Gemini API key is required.");
    const started = Date.now();
    const model = req.model.replace(/^models\//, "");
    const res = await fetchJson(`${ctx.baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": ctx.apiKey, ...ctx.extraHeaders },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: req.messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
        generationConfig: {
          maxOutputTokens: req.maxTokens ?? 4000,
          ...(req.jsonSchema && ctx.capabilities.jsonMode !== "none" ? { responseMimeType: "application/json" } : {}),
        },
      }),
      timeoutMs: ctx.timeoutMs,
      label: "Gemini",
      signal: req.signal,
    });
    const data = res.json as GeminiResponse;
    if (data.promptFeedback?.blockReason) throw new AIError("refused", "Gemini blocked this request.");
    const cand = data.candidates?.[0];
    const text = cand?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!text) throw new AIError("invalid_output", "Gemini returned an empty response.", undefined, true);
    return {
      text,
      finishReason: cand?.finishReason,
      usage: { inputTokens: data.usageMetadata?.promptTokenCount, outputTokens: data.usageMetadata?.candidatesTokenCount },
      latencyMs: Date.now() - started,
    };
  },

  async listModels(ctx) {
    if (!ctx.apiKey) throw new AIError("config", "A Gemini API key is required.");
    const res = await fetchJson(`${ctx.baseUrl}/models?pageSize=200`, {
      headers: { "x-goog-api-key": ctx.apiKey },
      timeoutMs: Math.min(ctx.timeoutMs, 20_000),
      label: "Gemini",
    });
    const data = res.json as { models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] };
    return (data.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => ({ id: m.name.replace(/^models\//, ""), label: m.displayName }));
  },
};
