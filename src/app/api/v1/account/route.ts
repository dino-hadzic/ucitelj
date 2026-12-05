import { z } from "zod";
import { db } from "@/server/db";
import { verifyPassword } from "@/server/auth/password";
import { destroyAuthSession } from "@/server/auth/session";
import { body, fail, route } from "@/server/http";

/** Permanently delete the account and everything owned by it (cascade). */
export const DELETE = route(async ({ req, user }) => {
  const { password } = await body(req, z.object({ password: z.string().min(1) }));
  const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!(await verifyPassword(password, row.passwordHash))) throw fail(403, "invalid_credentials", "Password is incorrect.");
  await destroyAuthSession();
  await db.user.delete({ where: { id: user.id } });
  return { ok: true };
}, { limit: 5, name: "account.delete" });
