import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import type { User } from "@prisma/client";
import { db } from "../db";
import { env } from "../env";

export const SESSION_COOKIE = "ucitelj_session";
const SESSION_DAYS = 30;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function createAuthSession(userId: string, userAgent?: string | null) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.authSession.create({
    data: { userId, tokenHash: sha256(token), expiresAt, userAgent: userAgent?.slice(0, 200) ?? null },
  });
  const jar = await cookies();
  // Plain-http installs need a non-Secure cookie. Behind the launcher's phone gateway the request is https; mark it Secure
  // so the browser never sends it to the plain-http setup page on the same host. A spoofed header only breaks the spoofer's own login.
  const viaHttps = (await headers()).get("x-forwarded-proto") === "https";
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: viaHttps || new URL(env().APP_ORIGIN).protocol === "https:",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroyAuthSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.authSession.deleteMany({ where: { tokenHash: sha256(token) } });
  jar.delete(SESSION_COOKIE);
}

export type SafeUser = Pick<User, "id" | "email" | "displayName">;

/** Resolve the current user from the session cookie, or null. */
export async function currentUser(): Promise<SafeUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.authSession.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: { select: { id: true, email: true, displayName: true } } },
  });
  if (!session || session.expiresAt < new Date()) return null;
  // Touch at most once per hour to avoid a write per request.
  if (Date.now() - session.lastSeenAt.getTime() > 3_600_000) {
    await db.authSession.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  return session.user;
}
