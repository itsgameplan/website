import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Keys for sending telemetry: "gplan_p_<10 characters>_<43 characters>". The middle letter is the environment, so a
 * staging key is recognisable before it ends up in production. The first three parts are stored and shown as the key's
 * name; of the whole key only a SHA-256 digest is kept. That is enough: 256 random bits can't be guessed or looked up.
 */
export type Environment = "PRODUCTION" | "STAGING" | "DEVELOPMENT";
export const ENVIRONMENTS: readonly Environment[] = ["PRODUCTION", "STAGING", "DEVELOPMENT"];
const LETTER: Record<Environment, string> = { PRODUCTION: "p", STAGING: "s", DEVELOPMENT: "d" };
const KEY = /^(gplan_[psd]_[a-f0-9]{10})_[A-Za-z0-9_-]{43}$/;

export const digestOf = (key: string) => createHash("sha256").update(key).digest("hex");
export function createKey(environment: Environment) {
  const prefix = `gplan_${LETTER[environment]}_${randomBytes(5).toString("hex")}`, key = `${prefix}_${randomBytes(32).toString("base64url")}`;
  return { key, prefix, digest: digestOf(key) };
}
/** The stored name of a key, or null when the text isn't a key at all. */
export const prefixOf = (key: string) => KEY.exec(key)?.[1] ?? null;
export const sameDigest = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** A reference, scrambled per deployment: the same person can't be followed from one application to another. With the server's
 *  secret, so that someone who has only the database can't find it out by trying all phone numbers. */
export const sessionDigest = (deploymentId: string, ref: string) => createHmac("sha256", process.env.BETTER_AUTH_SECRET ?? "").update(`${deploymentId}:${ref}`).digest("hex").slice(0, 32);
