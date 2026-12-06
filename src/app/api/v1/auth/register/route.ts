import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/server/db";
import { hashPassword } from "@/server/auth/password";
import { createAuthSession } from "@/server/auth/session";
import { body, fail, publicRoute } from "@/server/http";

const Input = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(10, "Use at least 10 characters.").max(200),
  displayName: z.string().trim().max(60).optional(),
});

export const POST = publicRoute(
  async ({ req }) => {
    const input = await body(req, Input);
    const exists = await db.user.findUnique({ where: { email: input.email }, select: { id: true } });
    if (exists) throw fail(409, "email_taken", "An account with that email already exists.");
    const user = await db.user
      .create({
      data: {
        email: input.email,
        displayName: input.displayName || null,
        passwordHash: await hashPassword(input.password),
        preferences: { create: {} },
      },
      select: { id: true, email: true, displayName: true },
      })
      .catch((e) => {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw fail(409, "email_taken", "An account with that email already exists.");
        throw e;
      });
    await createAuthSession(user.id, req.headers.get("user-agent"));
    return { user };
  },
  { name: "auth.register", limit: 10 },
);
