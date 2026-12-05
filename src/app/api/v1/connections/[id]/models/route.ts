import { getProvider } from "@/server/ai/catalog";
import { resolveConnection } from "@/server/ai/registry";
import { AIError } from "@/server/ai/types";
import { route } from "@/server/http";
import { ownedConnection } from "@/server/services/connections";

/** Dynamic model discovery where the provider supports it; otherwise suggestions + manual entry. */
export const GET = route<{ id: string }>(async ({ user, params }) => {
  const c = await ownedConnection(user.id, params.id);
  const def = getProvider(c.providerId);
  const suggested = def?.suggestedModels ?? [];
  if (!def?.modelDiscovery) return { models: suggested.map((id) => ({ id })), discovered: false };
  try {
    const p = await resolveConnection(c);
    const models = (await p.adapter.listModels?.(p.ctx)) ?? [];
    return { models: models.length ? models : suggested.map((id) => ({ id })), discovered: models.length > 0 };
  } catch (e) {
    return { models: suggested.map((id) => ({ id })), discovered: false, error: e instanceof AIError ? e.message : "Model discovery failed.", errorCode: e instanceof AIError ? `ai_${e.kind}` : "internal" };
  }
}, { limit: 30, name: "connections.models" });
