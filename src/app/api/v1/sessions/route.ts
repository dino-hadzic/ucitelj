import { z } from "zod";
import { db } from "@/server/db";
import { body, route } from "@/server/http";
import { createSession, toSessionDTO } from "@/server/tutor/service";

export const GET = route(async ({ user }) => {
  const rows = await db.learningSession.findMany({
    where: { userId: user.id },
    orderBy: { lastActivityAt: "desc" },
    take: 100,
    include: { skills: { select: { level: true, parentId: true, id: true } } },
  });
  return {
    sessions: rows.map((r) => {
      const leaves = r.skills.filter((s) => !r.skills.some((c) => c.parentId === s.id));
      const overall = leaves.length ? Math.round((leaves.reduce((a, s) => a + s.level, 0) / (leaves.length * 5)) * 100) : null;
      const { skills: _s, ...rest } = r;
      return { ...toSessionDTO(rest), overall, skillCount: leaves.length };
    }),
  };
});

export const POST = route(async ({ req, user }) => {
  const input = await body(req, z.object({ title: z.string().max(80).optional(), connectionId: z.string().nullable().optional(), model: z.string().max(200).nullable().optional() }));
  const row = await createSession(user.id, input);
  return { session: toSessionDTO(row) };
}, { limit: 30, name: "sessions.create" });
