import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { AIError } from "./types";

/**
 * SSRF guard for user-supplied endpoints. Blocks loopback/private/link-local targets
 * unless ALLOW_PRIVATE_ENDPOINTS=true (needed for local Ollama / LM Studio / vLLM).
 */
function isPrivateV4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** IPv4 embedded in an IPv4-mapped/compatible IPv6 address, in dotted (::ffff:1.2.3.4) or hex (::ffff:102:304) form. */
function embeddedV4(l: string): string | null {
  const m = l.match(/^::(?:ffff:(?:0:)?)?(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/);
  if (!m) return null;
  if (m[1]) return m[1];
  const hi = parseInt(m[2], 16), lo = parseInt(m[3], 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

function isPrivate(ip: string): boolean {
  if (!ip.includes(":")) return isPrivateV4(ip);
  const l = ip.toLowerCase();
  const v4 = embeddedV4(l);
  if (v4) return isPrivateV4(v4);
  return l === "::1" || l === "::" || /^f[cd]/.test(l) || /^fe[89ab]/.test(l) || l.startsWith("ff") || l.startsWith("64:ff9b:");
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
