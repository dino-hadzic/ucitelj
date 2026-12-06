import { z } from "zod";
import { db } from "@/server/db";
import { getProvider } from "@/server/ai/catalog";
import { connectionAad } from "@/server/ai/registry";
import { maskKey, seal } from "@/server/crypto/secrets";
import { body, fail, route } from "@/server/http";
import { ownedConnection, toConnectionDTO } from "@/server/services/connections";

const Patch = z.object({
  label: z.string().trim().min(1).max(60).optional(),
  baseUrl: z.string().trim().url().max(300).nullable().optional(),
  apiKey: z.string().trim().min(1).max(500).optional(), // replace key
  clearKey: z.boolean().optional(),
  defaultModel: z.string().trim().max(200).nullable().optional(),
  extraHeaders: z.record(z.string().regex(/^[a-z0-9-]{1,64}$/i), z.string().max(500)).optional(),
});

export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const c = await ownedConnection(user.id, params.id);
  const input = await body(req, Patch);
  if (input.baseUrl && !getProvider(c.providerId)?.baseUrlEditable) throw fail(400, "base_url_fixed", "This provider's endpoint cannot be changed.");
  const keyData = input.apiKey
    ? (() => {
        const s = seal(input.apiKey!, connectionAad(c));
        return { keyCipher: s.cipher, keyIv: s.iv, keyTag: s.tag, keyVersion: s.version, keyHint: maskKey(input.apiKey!), status: "untested" };
      })()
    : input.clearKey
      ? { keyCipher: null, keyIv: null, keyTag: null, keyVersion: null, keyHint: null, status: "untested" }
      : {};
  const row = await db.providerConnection.update({
    where: { id: c.id },
    data: {
      ...(input.label ? { label: input.label } : {}),
      ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl, status: "untested" } : {}),
      ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
      ...(input.extraHeaders ? { extraHeaders: input.extraHeaders } : {}),
      ...keyData,
    },
  });
  if (input.defaultModel !== undefined)
    await db.userPreferences.updateMany({ where: { userId: user.id, defaultConnectionId: c.id }, data: { defaultModel: input.defaultModel } });
  return { connection: toConnectionDTO(row) };
});

/** Deleting removes the ciphertext permanently. Sessions keep their history and fall back to the default provider. */
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const c = await ownedConnection(user.id, params.id);
  await db.$transaction([
    db.userPreferences.updateMany({ where: { userId: user.id, defaultConnectionId: c.id }, data: { defaultConnectionId: null } }),
    db.providerConnection.delete({ where: { id: c.id } }),
  ]);
  return { ok: true };
});
