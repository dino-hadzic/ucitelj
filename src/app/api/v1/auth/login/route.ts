import { z } from "zod";
import { db } from "@/server/db";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { createAuthSession } from "@/server/auth/session";
import { body, clientIp, fail, publicRoute } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";

const Input = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) });
let dummyHash: Promise<string> | null = null;

export const POST = publicRoute(
  async ({ req }) => {
    const input = await body(req, Input);
    // The per-IP limit covers brute force when the IP is known; otherwise cap guesses per account.
    const rl = clientIp(req) ? { ok: true, retryAfterMs: 0 } : rateLimit(`login-email:${input.email}`, 10);
    if (!rl.ok) throw fail(429, "rate_limited", "Too many attempts. Try again shortly.", { retryAfterMs: rl.retryAfterMs });
    const user = await db.user.findUnique({ where: { email: input.email } });
    // Equalise timing between unknown email and wrong password.
    dummyHash ??= hashPassword("timing-equaliser");
    const ok = user ? await verifyPassword(input.password, user.passwordHash) : (await verifyPassword(input.password, await dummyHash), false);
    if (!user || !ok) throw fail(401, "invalid_credentials", "Email or password is incorrect.");
    await createAuthSession(user.id, req.headers.get("user-agent"));
    return { user: { id: user.id, email: user.email, displayName: user.displayName } };
  },
  { name: "auth.login", limit: 10 },
);
