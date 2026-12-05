import { z } from "zod";
import { db } from "@/server/db";
import { body, fail, route } from "@/server/http";
import { toSessionDTO } from "@/server/tutor/service";
import { sessionView } from "@/server/tutor/views";

export const GET = route<{ id: string }>(async ({ user, params }) => sessionView(user.id, params.id));

/** Switch provider/model (learning state is untouched), rename, or change target before the course completes. */
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const input = await body(req, z.object({ title: z.string().trim().min(1).max(80).optional(), connectionId: z.string().nullable().optional(), model: z.string().trim().max(200).nullable().optional(), target: z.union([z.literal(4), z.literal(5)]).optional() }));
  const row = await db.learningSession.findFirst({ where: { id: params.id, userId: user.id } });
  if (!row) throw fail(404, "not_found", "Session not found.");
  if (input.connectionId) await db.providerConnection.findFirst({ where: { id: input.connectionId, userId: user.id } }).then((c) => { if (!c) throw fail(400, "bad_connection", "Unknown connection."); });
  if (input.target && row.state === "completed") throw fail(400, "completed", "This course is already complete.");
  const updated = await db.learningSession.update({ where: { id: row.id }, data: { ...input, version: { increment: 1 } } });
  return { session: toSessionDTO(updated) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const res = await db.learningSession.deleteMany({ where: { id: params.id, userId: user.id } });
  if (!res.count) throw fail(404, "not_found", "Session not found.");
  return { ok: true };
});
