import "server-only";
import { redact } from "../../logger";
import { AIError, errorFromStatus } from "../types";

/** fetch with timeout + normalised errors. Response bodies are only kept (redacted, truncated) for logs. */
export async function fetchJson(
  url: string,
  init: RequestInit & { timeoutMs: number; label: string },
): Promise<{ json: unknown; status: number }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error("timeout")), init.timeoutMs);
  const outer = init.signal;
  if (outer) outer.addEventListener("abort", () => ctrl.abort(outer.reason), { once: true });
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store", redirect: "manual" });
  } catch (e) {
    clearTimeout(timer);
    if (ctrl.signal.aborted) throw new AIError("timeout", `${init.label} did not respond in time.`, undefined, true);
    throw new AIError("network", `Could not reach ${init.label}. Check the endpoint and your connection.`, undefined, true, String(redact((e as Error).message)));
  }
  clearTimeout(timer);
  const text = await res.text();
  if (!res.ok) throw errorFromStatus(res.status, init.label, String(redact(text.slice(0, 500))));
  try {
    return { json: JSON.parse(text), status: res.status };
  } catch {
    throw new AIError("invalid_output", `${init.label} returned a non-JSON response.`, res.status, true);
  }
}
