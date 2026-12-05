import "server-only";
import type { ProviderConnection } from "@prisma/client";
import { open } from "../crypto/secrets";
import { env } from "../env";
import { anthropicAdapter } from "./adapters/anthropic";
import { geminiAdapter } from "./adapters/gemini";
import { mockAdapter } from "./adapters/mock";
import { openAICompatible } from "./adapters/openai-compatible";
import { getProvider, type Protocol, type ProviderDef } from "./catalog";
import { assertSafeEndpoint } from "./url-guard";
import { AIError, type AIAdapter, type ProviderContext } from "./types";

const ADAPTERS: Record<Protocol, AIAdapter> = {
  "openai-compatible": openAICompatible,
  anthropic: anthropicAdapter,
  gemini: geminiAdapter,
  mock: mockAdapter,
};

export const connectionAad = (c: { id: string; userId: string }) => `provider-connection:${c.id}:${c.userId}`;

export interface ResolvedProvider {
  def: ProviderDef;
  adapter: AIAdapter;
  ctx: ProviderContext;
}

/** Turn a stored connection into a ready adapter + context. The decrypted key lives only in this object. */
export async function resolveConnection(conn: ProviderConnection): Promise<ResolvedProvider> {
  const def = getProvider(conn.providerId);
  if (!def) throw new AIError("config", "This provider is no longer supported.");
  const e = env();
  if (def.protocol === "mock" && !e.ENABLE_MOCK_PROVIDER) throw new AIError("config", "The development mock provider is disabled on this server.");
  const baseUrl = (def.baseUrlEditable && conn.baseUrl) || def.defaultBaseUrl || conn.baseUrl || "";
  if (def.protocol !== "mock") {
    if (!baseUrl) throw new AIError("config", "This connection needs an endpoint URL.");
    await assertSafeEndpoint(baseUrl, e.ALLOW_PRIVATE_ENDPOINTS);
  }
  let apiKey: string | null = null;
  if (conn.keyCipher && conn.keyIv && conn.keyTag && conn.keyVersion) {
    try {
      apiKey = open({ cipher: conn.keyCipher, iv: conn.keyIv, tag: conn.keyTag, version: conn.keyVersion }, connectionAad(conn));
    } catch {
      throw new AIError("config", "The stored API key could not be decrypted. Please re-enter it.");
    }
  } else if (def.id === "openai" && e.OPENAI_API_KEY) apiKey = e.OPENAI_API_KEY;
  else if (def.id === "anthropic" && e.ANTHROPIC_API_KEY) apiKey = e.ANTHROPIC_API_KEY;
  else if (def.id === "gemini" && e.GEMINI_API_KEY) apiKey = e.GEMINI_API_KEY;
  else if (def.id === "openrouter" && e.OPENROUTER_API_KEY) apiKey = e.OPENROUTER_API_KEY;
  if (def.keyRequired && !apiKey) throw new AIError("config", `${def.name} needs an API key.`);
  const extraHeaders = Object.fromEntries(
    Object.entries((conn.extraHeaders as Record<string, string> | null) ?? {}).filter(([k, v]) => typeof v === "string" && /^[a-z0-9-]{1,64}$/i.test(k)),
  );
  return {
    def,
    adapter: ADAPTERS[def.protocol],
    ctx: {
      baseUrl,
      apiKey,
      extraHeaders,
      capabilities: { jsonMode: def.jsonMode, streaming: false, modelDiscovery: def.modelDiscovery, contextTokens: null },
      timeoutMs: e.AI_REQUEST_TIMEOUT_MS,
    },
  };
}
