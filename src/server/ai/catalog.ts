import type { JsonMode } from "./types";

/**
 * Provider catalog. Adding an OpenAI-compatible provider is a data change only.
 *
 * `verified` records what has actually been exercised end-to-end in this repository
 * (see docs/PROVIDERS.md). Everything else is implemented against the provider's
 * documented API but NOT yet tested here — the UI says so.
 *
 * No model ids are hard-coded except where the vendor's current ids are known; model
 * discovery (/models) and manual entry are the primary path.
 */
export type Protocol = "openai-compatible" | "anthropic" | "gemini" | "mock";
export type ProviderGroup = "direct" | "gateway" | "inference" | "local" | "enterprise" | "dev";

export interface ProviderDef {
  id: string;
  name: string;
  group: ProviderGroup;
  protocol: Protocol;
  defaultBaseUrl: string | null; // null = user must supply
  baseUrlEditable: boolean;
  keyRequired: boolean;
  jsonMode: JsonMode;
  modelDiscovery: boolean;
  suggestedModels: string[];
  docsUrl: string;
  verified: "tested" | "untested";
  notes?: string;
}

const oai = (p: Omit<ProviderDef, "protocol" | "baseUrlEditable" | "keyRequired" | "modelDiscovery" | "suggestedModels" | "verified"> & Partial<ProviderDef>): ProviderDef => ({
  protocol: "openai-compatible",
  baseUrlEditable: false,
  keyRequired: true,
  modelDiscovery: true,
  suggestedModels: [],
  verified: "untested",
  ...p,
});

export const PROVIDERS: ProviderDef[] = [
  // ---- direct, first priority group
  oai({ id: "openai", name: "OpenAI", group: "direct", defaultBaseUrl: "https://api.openai.com/v1", jsonMode: "schema", docsUrl: "https://platform.openai.com/docs/api-reference/chat" }),
  {
    id: "anthropic", name: "Anthropic (Claude)", group: "direct", protocol: "anthropic", defaultBaseUrl: "https://api.anthropic.com", baseUrlEditable: false,
    keyRequired: true, jsonMode: "schema", modelDiscovery: true,
    suggestedModels: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
    docsUrl: "https://platform.claude.com/docs", verified: "untested",
  },
  {
    id: "gemini", name: "Google Gemini", group: "direct", protocol: "gemini", defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta", baseUrlEditable: false,
    keyRequired: true, jsonMode: "object", modelDiscovery: true, suggestedModels: [], docsUrl: "https://ai.google.dev/api", verified: "untested",
  },
  oai({ id: "openrouter", name: "OpenRouter", group: "gateway", defaultBaseUrl: "https://openrouter.ai/api/v1", jsonMode: "object", docsUrl: "https://openrouter.ai/docs" }),
  oai({ id: "deepseek", name: "DeepSeek", group: "direct", defaultBaseUrl: "https://api.deepseek.com/v1", jsonMode: "object", docsUrl: "https://api-docs.deepseek.com" }),
  oai({ id: "xai", name: "xAI (Grok)", group: "direct", defaultBaseUrl: "https://api.x.ai/v1", jsonMode: "object", docsUrl: "https://docs.x.ai" }),
  oai({ id: "moonshot", name: "Moonshot AI (Kimi)", group: "direct", defaultBaseUrl: "https://api.moonshot.ai/v1", jsonMode: "object", docsUrl: "https://platform.moonshot.ai/docs" }),
  oai({ id: "qwen", name: "Alibaba (Qwen, DashScope intl.)", group: "direct", defaultBaseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", baseUrlEditable: true, jsonMode: "object", docsUrl: "https://www.alibabacloud.com/help/en/model-studio" }),
  // ---- second group
  oai({ id: "groq", name: "Groq", group: "inference", defaultBaseUrl: "https://api.groq.com/openai/v1", jsonMode: "object", docsUrl: "https://console.groq.com/docs" }),
  oai({ id: "together", name: "Together AI", group: "inference", defaultBaseUrl: "https://api.together.xyz/v1", jsonMode: "object", docsUrl: "https://docs.together.ai" }),
  oai({ id: "fireworks", name: "Fireworks AI", group: "inference", defaultBaseUrl: "https://api.fireworks.ai/inference/v1", jsonMode: "object", docsUrl: "https://docs.fireworks.ai" }),
  oai({ id: "mistral", name: "Mistral AI", group: "direct", defaultBaseUrl: "https://api.mistral.ai/v1", jsonMode: "object", docsUrl: "https://docs.mistral.ai" }),
  oai({ id: "zai", name: "Z.ai (GLM)", group: "direct", defaultBaseUrl: "https://api.z.ai/api/paas/v4", baseUrlEditable: true, jsonMode: "none", docsUrl: "https://docs.z.ai" }),
  oai({ id: "minimax", name: "MiniMax", group: "direct", defaultBaseUrl: "https://api.minimax.io/v1", baseUrlEditable: true, jsonMode: "none", modelDiscovery: false, docsUrl: "https://platform.minimax.io/docs" }),
  oai({ id: "cohere", name: "Cohere (compatibility API)", group: "direct", defaultBaseUrl: "https://api.cohere.ai/compatibility/v1", jsonMode: "object", docsUrl: "https://docs.cohere.com/docs/compatibility-api" }),
  oai({ id: "huggingface", name: "Hugging Face Inference Providers", group: "inference", defaultBaseUrl: "https://router.huggingface.co/v1", jsonMode: "none", docsUrl: "https://huggingface.co/docs/inference-providers" }),
  oai({ id: "cerebras", name: "Cerebras", group: "inference", defaultBaseUrl: "https://api.cerebras.ai/v1", jsonMode: "object", docsUrl: "https://inference-docs.cerebras.ai" }),
  oai({ id: "deepinfra", name: "DeepInfra", group: "inference", defaultBaseUrl: "https://api.deepinfra.com/v1/openai", jsonMode: "object", docsUrl: "https://deepinfra.com/docs" }),
  // ---- third group
  oai({ id: "nvidia", name: "NVIDIA NIM", group: "inference", defaultBaseUrl: "https://integrate.api.nvidia.com/v1", baseUrlEditable: true, jsonMode: "none", docsUrl: "https://docs.api.nvidia.com" }),
  oai({ id: "azure-openai", name: "Azure AI Foundry (OpenAI-compatible v1 endpoint)", group: "enterprise", defaultBaseUrl: null, baseUrlEditable: true, jsonMode: "object", modelDiscovery: false, docsUrl: "https://learn.microsoft.com/azure/ai-foundry/", notes: "Use your resource's /openai/v1 base URL; model = deployment name." }),
  oai({ id: "litellm", name: "LiteLLM proxy", group: "gateway", defaultBaseUrl: "http://localhost:4000/v1", baseUrlEditable: true, keyRequired: false, jsonMode: "object", docsUrl: "https://docs.litellm.ai" }),
  oai({ id: "portkey", name: "Portkey gateway", group: "gateway", defaultBaseUrl: "https://api.portkey.ai/v1", baseUrlEditable: true, jsonMode: "object", docsUrl: "https://portkey.ai/docs", notes: "Add x-portkey-* routing headers as extra headers." }),
  oai({ id: "ollama", name: "Ollama (local)", group: "local", defaultBaseUrl: "http://localhost:11434/v1", baseUrlEditable: true, keyRequired: false, jsonMode: "object", docsUrl: "https://github.com/ollama/ollama/blob/main/docs/openai.md", verified: "tested", notes: "JSON mode via json_object (works on all Ollama versions). Small models (≤8B) frequently break the response contract; see docs/PROVIDERS.md." }),
  oai({ id: "lmstudio", name: "LM Studio (local)", group: "local", defaultBaseUrl: "http://localhost:1234/v1", baseUrlEditable: true, keyRequired: false, jsonMode: "none", docsUrl: "https://lmstudio.ai/docs/app/api" }),
  oai({ id: "vllm", name: "vLLM (self-hosted)", group: "local", defaultBaseUrl: "http://localhost:8000/v1", baseUrlEditable: true, keyRequired: false, jsonMode: "schema", docsUrl: "https://docs.vllm.ai" }),
  oai({ id: "llamacpp", name: "llama.cpp server", group: "local", defaultBaseUrl: "http://localhost:8080/v1", baseUrlEditable: true, keyRequired: false, jsonMode: "schema", docsUrl: "https://github.com/ggml-org/llama.cpp/tree/master/tools/server" }),
  oai({ id: "custom-openai", name: "Custom OpenAI-compatible endpoint", group: "local", defaultBaseUrl: null, baseUrlEditable: true, keyRequired: false, jsonMode: "none", docsUrl: "", notes: "JSON mode off by default; responses are validated and retried." }),
  {
    id: "mock", name: "Scripted mock (development only)", group: "dev", protocol: "mock", defaultBaseUrl: null, baseUrlEditable: false, keyRequired: false,
    jsonMode: "schema", modelDiscovery: true, suggestedModels: ["mock-tutor"], docsUrl: "", verified: "tested",
    notes: "Deterministic canned responses for UI/engine testing. Not a real model. Disabled unless ENABLE_MOCK_PROVIDER=true.",
  },
];

/** Planned, not yet implemented natively (most are reachable via a gateway or OpenAI-compatible endpoint). */
export const PLANNED_PROVIDERS = ["Amazon Bedrock (native)", "Google Vertex AI (native)", "Cohere v2 (native)", "Replicate", "Cloudflare Workers AI", "Requesty", "Meta Llama API"];

export function getProvider(id: string): ProviderDef | undefined {
  return PROVIDERS.find((p) => p.id === id);
}
