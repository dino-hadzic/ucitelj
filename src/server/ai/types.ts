/**
 * Canonical AI interface. The tutoring engine only ever sees these types —
 * provider message formats stay inside adapters.
 */
export type Role = "user" | "assistant";

export interface CanonicalMessage {
  role: Role;
  content: string;
}

export type JsonMode = "schema" | "object" | "none";

export interface ModelCapabilities {
  jsonMode: JsonMode; // native structured output support
  streaming: boolean;
  modelDiscovery: boolean;
  contextTokens: number | null; // null = unknown; engine then uses a conservative budget
}

export interface ChatRequest {
  model: string;
  system: string;
  messages: CanonicalMessage[];
  /** JSON Schema of the expected object, when structured output is wanted. */
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface ChatResult {
  text: string;
  usage?: { inputTokens?: number; outputTokens?: number };
  finishReason?: string;
  latencyMs: number;
}

export interface ModelInfo {
  id: string;
  label?: string;
}

export interface ProviderContext {
  baseUrl: string;
  apiKey: string | null;
  extraHeaders: Record<string, string>;
  capabilities: ModelCapabilities;
  timeoutMs: number;
}

export interface AIAdapter {
  chat(req: ChatRequest, ctx: ProviderContext): Promise<ChatResult>;
  listModels?(ctx: ProviderContext): Promise<ModelInfo[]>;
}

export type AIErrorKind =
  | "auth"
  | "not_found"
  | "rate_limit"
  | "quota"
  | "timeout"
  | "bad_request"
  | "server"
  | "network"
  | "invalid_output"
  | "refused"
  | "config";

/** Normalised provider error. `message` is safe to show users (no secrets, no raw bodies). */
export class AIError extends Error {
  constructor(
    public kind: AIErrorKind,
    message: string,
    public status?: number,
    public retryable = false,
    public detail?: string, // server-side only (logs), already redacted
  ) {
    super(message);
  }
}

/** Out-of-credit responses: OpenAI `insufficient_quota` (429), OpenRouter 402, Anthropic "credit balance is too low" (400). */
export const isQuotaError = (status: number | undefined, detail = "") =>
  status === 402 || /insufficient_quota|exceeded your current quota|credit balance is too low|insufficient (credits|balance)/i.test(detail);

export function errorFromStatus(status: number, providerLabel: string, detail?: string): AIError {
  if (isQuotaError(status, detail)) return new AIError("quota", `${providerLabel} says this account has no credit or quota left (HTTP ${status}).`, status, false, detail);
  if (status === 401 || status === 403) return new AIError("auth", `${providerLabel} rejected the API key (HTTP ${status}).`, status, false, detail);
  if (status === 404) return new AIError("not_found", `${providerLabel} could not find that model or endpoint (HTTP 404).`, status, false, detail);
  if (status === 429) return new AIError("rate_limit", `${providerLabel} is rate-limiting requests. Try again shortly.`, status, true, detail);
  if (status === 408) return new AIError("timeout", `${providerLabel} timed out.`, status, true, detail);
  if (status >= 500) return new AIError("server", `${providerLabel} had a server error (HTTP ${status}).`, status, true, detail);
  return new AIError("bad_request", `${providerLabel} rejected the request (HTTP ${status}).`, status, false, detail);
}
