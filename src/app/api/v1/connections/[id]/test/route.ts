import { z } from "zod";
import { db } from "@/server/db";
import { resolveConnection } from "@/server/ai/registry";
import { AIError } from "@/server/ai/types";
import { body, route } from "@/server/http";
import { log } from "@/server/logger";
import { ownedConnection, toConnectionDTO } from "@/server/services/connections";

/** Live connection test: a tiny real completion against the chosen model. */
export const POST = route<{ id: string }>(async ({ req, user, params }) => {
  const c = await ownedConnection(user.id, params.id);
  const { model } = await body(req, z.object({ model: z.string().trim().max(200).optional() }));
  const useModel = model || c.defaultModel;
  let status = "ok";
  let lastError: string | null = null;
  let lastErrorCode: string | null = null;
  let latencyMs: number | null = null;
  let reply: string | null = null;
  try {
    if (!useModel) throw new AIError("config", "Choose a model to test.");
    const p = await resolveConnection(c);
    const res = await p.adapter.chat(
      { model: useModel, system: "You are a connectivity check.", messages: [{ role: "user", content: "Reply with exactly the word: ready" }], maxTokens: 400 },
      { ...p.ctx, timeoutMs: Math.min(p.ctx.timeoutMs, 60_000) },
    );
    latencyMs = res.latencyMs;
    reply = res.text.slice(0, 40);
  } catch (e) {
    status = "error";
    lastError = e instanceof AIError ? e.message : "Unexpected error while testing the connection.";
    lastErrorCode = e instanceof AIError ? `ai_${e.kind}` : "internal";
    log.warn("provider.test_failed", { provider: c.providerId, kind: e instanceof AIError ? e.kind : "unknown", detail: e instanceof AIError ? e.detail : String(e) });
  }
  const row = await db.providerConnection.update({ where: { id: c.id }, data: { status, lastError, lastErrorCode, lastTestedAt: new Date(), ...(useModel && status === "ok" ? { defaultModel: useModel } : {}) } });
  return { connection: toConnectionDTO(row), result: { ok: status === "ok", latencyMs, reply, error: lastError, errorCode: lastErrorCode } };
}, { limit: 20, name: "connections.test" });
