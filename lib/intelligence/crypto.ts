import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * AES-256-GCM envelope for OAuth tokens and PKCE verifiers.
 * Key: INTELLIGENCE_TOKEN_ENCRYPTION_KEY = base64 of 32 random bytes (`openssl rand -base64 32`).
 * Rotation: set the new key as INTELLIGENCE_TOKEN_ENCRYPTION_KEY with INTELLIGENCE_TOKEN_KEY_VERSION=N+1
 * and keep the old one as INTELLIGENCE_TOKEN_ENCRYPTION_KEY_V<N>; ciphertexts carry their version.
 * Format: v<version>.<iv b64url>.<tag b64url>.<ciphertext b64url>. Plaintext never leaves this module except to callers.
 */
export class TokenCryptoError extends Error {}

const currentVersion = () => Number(process.env.INTELLIGENCE_TOKEN_KEY_VERSION || 1);

function keyFor(version: number): Buffer {
  const raw = version === currentVersion() ? process.env.INTELLIGENCE_TOKEN_ENCRYPTION_KEY : process.env[`INTELLIGENCE_TOKEN_ENCRYPTION_KEY_V${version}`];
  if (!raw) throw new TokenCryptoError("Token encryption key is not configured.");
  const key = Buffer.from(raw.trim(), "base64");
  if (key.length !== 32) throw new TokenCryptoError("Token encryption key must be 32 bytes (base64).");
  return key;
}

export function encryptSecret(plaintext: string, aad = "gp-intelligence"): string {
  const version = currentVersion();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(version), iv);
  cipher.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `v${version}.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ct.toString("base64url")}`;
}

export function decryptSecret(envelope: string, aad = "gp-intelligence"): string {
  const m = /^v(\d+)\.([\w-]+)\.([\w-]+)\.([\w-]*)$/.exec(envelope);
  if (!m) throw new TokenCryptoError("Malformed ciphertext.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", keyFor(Number(m[1])), Buffer.from(m[2], "base64url"));
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(Buffer.from(m[3], "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(m[4], "base64url")), decipher.final()]).toString("utf8");
  } catch (error) {
    if (error instanceof TokenCryptoError) throw error;
    throw new TokenCryptoError("Could not decrypt secret.");
  }
}

export const keyVersion = currentVersion;
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
