# Deployment

The app is a standard Next.js server plus PostgreSQL. It needs a Node host that supports long requests: tutoring turns
can take 10–90 s with slow models. Use a VM or container platform (Fly.io, Render, Railway, ECS, Cloud Run) or Vercel
with the turn route's `maxDuration` allowed by your plan.

## Checklist

1. **Postgres 16** (managed is recommended). Set `DATABASE_URL` and enable TLS (`?sslmode=require`).
2. **Secrets** go in the platform's secret manager, never in the repo:
   * `APP_ENCRYPTION_KEY`: `openssl rand -base64 32`. Back it up. Losing it makes stored provider keys
     unrecoverable (users would need to re-enter them).
   * `APP_ORIGIN`: your public https origin, used for CSRF origin checks.
3. **Flags:** `ENABLE_MOCK_PROVIDER=false` (the app refuses to start with it on in production) and
   `ALLOW_PRIVATE_ENDPOINTS=false` unless you deliberately host models on a private network.
4. Optionally set deployment-managed provider keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`,
   `OPENROUTER_API_KEY`). These are used when a user's connection for that provider has no key of its own.
5. Build and migrate:
   ```bash
   npm ci && npx prisma migrate deploy && npm run build && npm start
   ```
6. Serve over HTTPS only. Cookies are `Secure` in production.

## Scaling notes

* The rate limiter and the per-session busy lock are **in-memory**. With more than one instance, move them to Redis
  (the interfaces in `src/server/rate-limit.ts` and `withLock` in `src/server/tutor/service.ts` are the seams).
  Optimistic concurrency on `LearningSession.version` already protects data integrity across instances.
* Key rotation: set a new `APP_ENCRYPTION_KEY` with an incremented `APP_ENCRYPTION_KEY_VERSION`, and keep the old key
  available as `APP_ENCRYPTION_KEY_V<old>`. Old ciphertexts still decrypt and new writes use the new key.
* For KMS-managed keys, replace `masterKey()` in `src/server/crypto/secrets.ts` with a KMS data-key fetch.

## Future clients

All functionality is exposed through `/api/v1/*` JSON endpoints, and the domain logic (`src/domain`) has no web
dependencies. That makes Tauri, Electron or Expo clients a frontend-only effort; they would need bearer-token auth
alongside the cookie session. A web manifest is included for install-to-home-screen.
