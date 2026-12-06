import "server-only";
import { z } from "zod";

const bool = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  APP_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "APP_ENCRYPTION_KEY must be 32 bytes, base64-encoded"),
  APP_ENCRYPTION_KEY_VERSION: z.coerce.number().int().positive().default(1),
  APP_ORIGIN: z.string().url().default("http://localhost:3000"),
  ALLOW_PRIVATE_ENDPOINTS: bool,
  ENABLE_MOCK_PROVIDER: bool,
  TRUST_PROXY: bool, // read the client IP from X-Forwarded-For (only behind a reverse proxy)
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(90_000),
  RATE_LIMIT_TURNS_PER_MINUTE: z.coerce.number().int().positive().default(20),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

/** Validated environment. Throws a descriptive (secret-free) error on misconfiguration. */
export function env(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration — ${issues}`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.ENABLE_MOCK_PROVIDER) {
    throw new Error("ENABLE_MOCK_PROVIDER must not be enabled in production");
  }
  cached = parsed.data;
  return cached;
}
