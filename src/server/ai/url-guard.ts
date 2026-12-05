import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { AIError } from "./types";

/**
 * SSRF guard for user-supplied endpoints. Blocks loopback/private/link-local targets
 * unless ALLOW_PRIVATE_ENDPOINTS=true (needed for local Ollama / LM Studio / vLLM).
 */
function isPrivate(ip: string): boolean {
  if (ip.includes(":")) {
    const l = ip.toLowerCase();
    return l === "::1" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l === "::" || l.startsWith("::ffff:127.") || l.startsWith("::ffff:10.") || l.startsWith("::ffff:192.168.");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

export async function assertSafeEndpoint(raw: string, allowPrivate: boolean): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AIError("config", "The endpoint URL is not valid.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new AIError("config", "Endpoint must use http or https.");
  if (url.username || url.password) throw new AIError("config", "Put credentials in the API key field, not in the URL.");
  if (allowPrivate) return url;
  if (url.protocol !== "https:") throw new AIError("config", "Remote endpoints must use https.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!addrs.length) throw new AIError("config", "The endpoint host could not be resolved.");
  if (addrs.some(isPrivate)) throw new AIError("config", "Private-network endpoints are disabled on this server.");
  return url;
}
