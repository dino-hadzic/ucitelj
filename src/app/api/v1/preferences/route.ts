import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/server/db";
import { body, fail, route } from "@/server/http";
import { THEME_IDS } from "@/domain/themes/themes";
import { PERSONALITY_IDS } from "@/domain/personalities/personalities";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const Input = z
  .object({
    theme: z.enum(THEME_IDS),
    customTheme: z.object({ bg: hex, panel: hex, text: hex, accent: hex, border: hex, dim: hex }).nullable(),
    personality: z.enum(PERSONALITY_IDS),
    typewriter: z.boolean(),
    textSpeed: z.number().int().min(5).max(200),
    reducedMotion: z.boolean(),
    accessibleFont: z.boolean(),
    sound: z.boolean(),
    defaultTarget: z.union([z.literal(4), z.literal(5)]),
    preferredDifficulty: z.number().int().min(1).max(5),
    defaultConnectionId: z.string().nullable(),
    defaultModel: z.string().max(200).nullable(),
  })
  .partial();

export const GET = route(async ({ user }) => {
  const prefs = await db.userPreferences.upsert({ where: { userId: user.id }, create: { userId: user.id }, update: {} });
  return { preferences: prefs };
});

export const PUT = route(async ({ req, user }) => {
  const input = await body(req, Input);
  if (input.defaultConnectionId) {
    const c = await db.providerConnection.findFirst({ where: { id: input.defaultConnectionId, userId: user.id }, select: { id: true } });
    if (!c) throw fail(400, "bad_connection", "Unknown connection.");
  }
  const { customTheme, ...rest } = input;
  const data = { ...rest, ...(customTheme !== undefined ? { customTheme: customTheme ?? Prisma.DbNull } : {}) };
  const prefs = await db.userPreferences.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...data },
    update: data,
  });
  return { preferences: prefs };
});
