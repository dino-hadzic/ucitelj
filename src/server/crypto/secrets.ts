import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "../env";

/**
 * Envelope-style secret encryption (AES-256-GCM).
 * The master key comes from APP_ENCRYPTION_KEY; swap `masterKey()` for a KMS data-key
 * fetch in managed deployments. AAD binds a ciphertext to its owner + record so a
 * ciphertext copied to another row will not decrypt.
 */
export interface SealedSecret {
  cipher: string;
  iv: string;
  tag: string;
  version: number;
}

function masterKey(version: number): Buffer {
  const e = env();
  if (version !== e.APP_ENCRYPTION_KEY_VERSION) {
    // Rotation hook: add APP_ENCRYPTION_KEY_V<n> lookups here when rotating.
    const legacy = process.env[`APP_ENCRYPTION_KEY_V${version}`];
    if (!legacy) throw new Error(`No encryption key available for version ${version}`);
    return Buffer.from(legacy, "base64");
  }
  return Buffer.from(e.APP_ENCRYPTION_KEY, "base64");
}

export function seal(plaintext: string, aad: string): SealedSecret {
  const version = env().APP_ENCRYPTION_KEY_VERSION;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(version), iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return { cipher: enc.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), version };
}

export function open(sealed: SealedSecret, aad: string): string {
  const decipher = createDecipheriv("aes-256-gcm", masterKey(sealed.version), Buffer.from(sealed.iv, "base64"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(sealed.cipher, "base64")), decipher.final()]).toString("utf8");
}

/** Display-safe hint: first 3 + last 4 characters, never more than ~25% of a short key. */
export function maskKey(key: string): string {
  const k = key.trim();
  if (k.length <= 8) return "••••";
  return `${k.slice(0, 3)}…${k.slice(-4)}`;
}
