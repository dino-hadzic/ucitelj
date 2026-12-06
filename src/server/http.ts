import "server-only";
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { currentUser, type SafeUser } from "./auth/session";
import { env } from "./env";
import { log } from "./logger";
import { rateLimit } from "./rate-limit";

/** Error that is safe to show to the user. Anything else becomes a generic 500. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const fail = (status: number, code: string, message: string, extra?: Record<string, unknown>) =>
  new HttpError(status, code, message, extra);

/** CSRF defence for cookie-authenticated mutations: require same-origin requests. */
function assertSameOrigin(req: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw fail(403, "cross_site", "Cross-site request blocked.");
  const origin = req.headers.get("origin");
  if (origin) {
    const allowed = new Set([env().APP_ORIGIN, new URL(req.url).origin]);
    // Next derives req.url from the bind address (e.g. 0.0.0.0 in LAN mode), so also accept the Host the browser used.
    const host = req.headers.get("host");
    if (!allowed.has(origin) && !(host && URL.canParse(origin) && new URL(origin).host === host)) throw fail(403, "bad_origin", "Request origin not allowed.");
  }
}

type Ctx<P> = { params: Promise<P> };
type Handler<P> = (args: { req: Request; user: SafeUser; params: P }) => Promise<unknown>;
type PublicHandler<P> = (args: { req: Request; params: P }) => Promise<unknown>;

function toResponse(e: unknown, route: string) {
  if (e instanceof HttpError) {
    return NextResponse.json({ error: { code: e.code, message: e.message, ...e.extra } }, { status: e.status });
  }
  if (e instanceof ZodError) {
    return NextResponse.json(
      { error: { code: "invalid_input", message: "Invalid input.", issues: e.issues.map((i) => ({ path: i.path, message: i.message })) } },
      { status: 400 },
    );
  }
  log.error("route.unhandled", { route, error: e });
  return NextResponse.json({ error: { code: "internal", message: "Something went wrong on our side." } }, { status: 500 });
}

function wrapResult(result: unknown) {
  return result instanceof Response ? result : NextResponse.json(result ?? { ok: true });
}

/** Authenticated route handler with same-origin check, JSON errors and optional rate limit. */
export function route<P = Record<string, string>>(handler: Handler<P>, opts: { limit?: number; name?: string } = {}) {
  return async (req: Request, ctx: Ctx<P>) => {
    const name = opts.name ?? new URL(req.url).pathname;
    try {
      assertSameOrigin(req);
      const user = await currentUser();
      if (!user) throw fail(401, "unauthenticated", "Please sign in.");
      if (opts.limit) {
        const rl = rateLimit(`${user.id}:${opts.name ?? name}`, opts.limit);
        if (!rl.ok) throw fail(429, "rate_limited", "Slow down a little — too many requests.", { retryAfterMs: rl.retryAfterMs });
      }
      return wrapResult(await handler({ req, user, params: await ctx.params }));
    } catch (e) {
      return toResponse(e, name);
    }
  };
}

/** Client IP, only when a trusted proxy supplies it: the last X-Forwarded-For entry is the one it appended. */
export function clientIp(req: Request): string | undefined {
  return env().TRUST_PROXY ? req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || undefined : undefined;
}

export function publicRoute<P = Record<string, string>>(handler: PublicHandler<P>, opts: { limit?: number; name: string }) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      assertSameOrigin(req);
      if (opts.limit) {
        // Without a client IP all clients share one larger bucket.
        const ip = clientIp(req);
        const rl = ip ? rateLimit(`${ip}:${opts.name}`, opts.limit) : rateLimit(`shared:${opts.name}`, opts.limit * 6);
        if (!rl.ok) throw fail(429, "rate_limited", "Too many attempts. Try again shortly.", { retryAfterMs: rl.retryAfterMs });
      }
      return wrapResult(await handler({ req, params: await ctx.params }));
    } catch (e) {
      return toResponse(e, opts.name);
    }
  };
}

export async function body<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw fail(400, "invalid_json", "Request body must be JSON.");
  }
  return schema.parse(json);
}
