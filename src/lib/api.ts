/** Client-side JSON API helper. Errors carry the server's safe message and code. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "network", "Can't reach the server. Check your connection.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = (json as { error?: { code?: string; message?: string } & Record<string, unknown> }).error ?? {};
    if (res.status === 401 && typeof window !== "undefined" && !path.includes("/auth/")) window.location.href = "/login";
    throw new ApiError(res.status, e.code ?? "error", e.message ?? `Request failed (${res.status}).`, e);
  }
  return json as T;
}

/** What the UI keeps for an error: the safe message plus its code (for the ⓘ explanation). */
export type UiError = { message: string; code: string; detail?: string };

export function toUiError(e: unknown, fallback = "Something went wrong."): UiError {
  if (!(e instanceof ApiError)) return { message: fallback, code: "error" };
  const issue = (e.extra.issues as { path?: (string | number)[]; message?: string }[] | undefined)?.[0];
  const message = e.code === "invalid_input" && issue?.message ? `Invalid input${issue.path?.length ? ` (${issue.path.join(".")})` : ""}: ${issue.message}` : e.message;
  return { message, code: e.code, ...(typeof e.extra.reason === "string" ? { detail: e.extra.reason } : {}) };
}
