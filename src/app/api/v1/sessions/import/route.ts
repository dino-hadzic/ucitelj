import { z } from "zod";
import { ImportError, parseExport } from "@/domain/tutor/export";
import { db } from "@/server/db";
import { body, fail, route } from "@/server/http";
import { importSession, toSessionDTO } from "@/server/tutor/service";

export const POST = route(async ({ req, user }) => {
  const { text } = await body(req, z.object({ text: z.string().min(2).max(200_000) }));
  let data;
  try {
    data = parseExport(text);
  } catch (e) {
    if (e instanceof ImportError) throw fail(400, "bad_state", e.message);
    throw e;
  }
  const prefs = await db.userPreferences.findUnique({ where: { userId: user.id } });
  const row = await importSession(user.id, data, prefs?.defaultConnectionId ?? null, null);
  return { session: toSessionDTO(row) };
}, { limit: 10, name: "sessions.import" });
