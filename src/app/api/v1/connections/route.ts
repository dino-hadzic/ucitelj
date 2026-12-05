import { z } from "zod";
import { db } from "@/server/db";
import { getProvider } from "@/server/ai/catalog";
import { connectionAad } from "@/server/ai/registry";
import { maskKey, seal } from "@/server/crypto/secrets";
import { env } from "@/server/env";
import { body, fail, route } from "@/server/http";
import { toConnectionDTO } from "@/server/services/connections";

const ConnectionInput = z.object({
  providerId: z.string().min(1).max(40),
  label: z.string().trim().min(1).max(60).optional(),
  baseUrl: z.string().trim().url().max(300).nullable().optional(),
  apiKey: z.string().trim().min(1).max(500).optional(),
  defaultModel: z.string().trim().max(200).nullable().optional(),
  extraHeaders: z.record(z.string().regex(/^[a-z0-9-]{1,64}$/i), z.string().max(500)).optional(),
});

export const GET = route(async ({ user }) => {
  const rows = await db.providerConnection.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
  return { connections: rows.map(toConnectionDTO) };
});

export const POST = route(async ({ req, user }) => {
  const input = await body(req, ConnectionInput);
  const def = getProvider(input.providerId);
  if (!def || (def.protocol === "mock" && !env().ENABLE_MOCK_PROVIDER)) throw fail(400, "unknown_provider", "Unknown provider.");
  if (def.protocol !== "mock" && !def.defaultBaseUrl && !input.baseUrl) throw fail(400, "base_url_required", "This provider needs an endpoint URL.");
  if (input.baseUrl && !def.baseUrlEditable) throw fail(400, "base_url_fixed", "This provider's endpoint cannot be changed.");
  const count = await db.providerConnection.count({ where: { userId: user.id } });
  if (count >= 25) throw fail(400, "too_many", "You can store up to 25 connections.");
  const created = await db.providerConnection.create({
    data: {
      userId: user.id,
      providerId: def.id,
      label: input.label || def.name,
      baseUrl: input.baseUrl ?? null,
      defaultModel: input.defaultModel ?? def.suggestedModels[0] ?? null,
      extraHeaders: input.extraHeaders ?? undefined,
    },
  });
  let row = created;
  if (input.apiKey) {
    const s = seal(input.apiKey, connectionAad(created));
    row = await db.providerConnection.update({
      where: { id: created.id },
      data: { keyCipher: s.cipher, keyIv: s.iv, keyTag: s.tag, keyVersion: s.version, keyHint: maskKey(input.apiKey) },
    });
  }
  // First connection becomes the default.
  const prefs = await db.userPreferences.findUnique({ where: { userId: user.id } });
  if (!prefs?.defaultConnectionId) {
    await db.userPreferences.upsert({
      where: { userId: user.id },
      create: { userId: user.id, defaultConnectionId: row.id, defaultModel: row.defaultModel },
      update: { defaultConnectionId: row.id, defaultModel: row.defaultModel },
    });
  }
  return { connection: toConnectionDTO(row) };
}, { limit: 30, name: "connections.create" });
