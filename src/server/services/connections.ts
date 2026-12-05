import "server-only";
import type { ProviderConnection } from "@prisma/client";
import { db } from "../db";
import { getProvider } from "../ai/catalog";
import { fail } from "../http";

/** Client-safe view of a connection. Never includes key material. */
export function toConnectionDTO(c: ProviderConnection) {
  const def = getProvider(c.providerId);
  return {
    id: c.id,
    providerId: c.providerId,
    providerName: def?.name ?? c.providerId,
    protocol: def?.protocol ?? null,
    verified: def?.verified ?? "untested",
    label: c.label,
    baseUrl: c.baseUrl,
    hasKey: !!c.keyCipher,
    keyHint: c.keyHint,
    defaultModel: c.defaultModel,
    extraHeaderNames: Object.keys((c.extraHeaders as object | null) ?? {}),
    status: c.status,
    lastError: c.lastError,
    lastErrorCode: c.lastErrorCode,
    lastTestedAt: c.lastTestedAt,
  };
}
export type ConnectionDTO = ReturnType<typeof toConnectionDTO>;

export async function ownedConnection(userId: string, id: string) {
  const c = await db.providerConnection.findFirst({ where: { id, userId } });
  if (!c) throw fail(404, "not_found", "Connection not found.");
  return c;
}
