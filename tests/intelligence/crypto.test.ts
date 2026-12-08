import { strict as assert } from "node:assert";
import { afterEach, beforeEach, test } from "node:test";
import { decryptSecret, encryptSecret, keyVersion, randomToken, safeEqual, sha256, TokenCryptoError } from "@/lib/intelligence/crypto";

const KEY1 = Buffer.alloc(32, 1).toString("base64"), KEY2 = Buffer.alloc(32, 2).toString("base64");
const ENV = ["INTELLIGENCE_TOKEN_ENCRYPTION_KEY", "INTELLIGENCE_TOKEN_KEY_VERSION", "INTELLIGENCE_TOKEN_ENCRYPTION_KEY_V1", "INTELLIGENCE_TOKEN_ENCRYPTION_KEY_V2"];
let saved: Record<string, string | undefined> = {};
beforeEach(() => { saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]])); for (const k of ENV) delete process.env[k]; process.env.INTELLIGENCE_TOKEN_ENCRYPTION_KEY = KEY1; });
afterEach(() => { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

test("round trip; version-tagged envelope; fresh IV each time; plaintext not visible", () => {
  const secret = "1//refresh-token-synthetic";
  const a = encryptSecret(secret, "refresh:u1"), b = encryptSecret(secret, "refresh:u1");
  assert.match(a, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.notEqual(a, b);
  assert.ok(!a.includes(secret) && !a.includes(Buffer.from(secret).toString("base64url")));
  assert.equal(decryptSecret(a, "refresh:u1"), secret);
  assert.equal(decryptSecret(encryptSecret(""), undefined), "");
  assert.equal(decryptSecret(encryptSecret("ünïcødé ✓")), "ünïcødé ✓");
});

test("tampering is detected (ciphertext, tag, iv)", () => {
  const env = encryptSecret("token-value", "aad");
  const [v, iv, tag, ct] = env.split(".");
  const flip = (s: string) => (s[0] === "A" ? "B" : "A") + s.slice(1);
  for (const forged of [`${v}.${iv}.${tag}.${flip(ct)}`, `${v}.${iv}.${flip(tag)}.${ct}`, `${v}.${flip(iv)}.${tag}.${ct}`]) {
    assert.throws(() => decryptSecret(forged, "aad"), TokenCryptoError);
  }
  assert.throws(() => decryptSecret("not-an-envelope", "aad"), /Malformed/);
});

test("wrong AAD (token bound to another user/purpose) cannot be decrypted", () => {
  const env = encryptSecret("token-value", "refresh:alice");
  assert.throws(() => decryptSecret(env, "refresh:bob"), /Could not decrypt/);
  assert.throws(() => decryptSecret(env, "access:alice"), /Could not decrypt/);
});

test("key rotation: new version for new ciphertexts, old version readable via _V<n>, unreadable once the old key is gone", () => {
  const old = encryptSecret("legacy", "aad");
  process.env.INTELLIGENCE_TOKEN_ENCRYPTION_KEY = KEY2;
  process.env.INTELLIGENCE_TOKEN_KEY_VERSION = "2";
  process.env.INTELLIGENCE_TOKEN_ENCRYPTION_KEY_V1 = KEY1;
  assert.equal(keyVersion(), 2);
  const fresh = encryptSecret("new", "aad");
  assert.match(fresh, /^v2\./);
  assert.equal(decryptSecret(old, "aad"), "legacy");
  assert.equal(decryptSecret(fresh, "aad"), "new");
  delete process.env.INTELLIGENCE_TOKEN_ENCRYPTION_KEY_V1;
  assert.throws(() => decryptSecret(old, "aad"), /not configured/);
  // a ciphertext claiming the old version but made with the new key does not decrypt either
  process.env.INTELLIGENCE_TOKEN_ENCRYPTION_KEY_V1 = KEY2;
  assert.throws(() => decryptSecret(old, "aad"), /Could not decrypt/);
});

test("missing or wrong-length key is a configuration error", () => {
  delete process.env.INTELLIGENCE_TOKEN_ENCRYPTION_KEY;
  assert.throws(() => encryptSecret("x"), /not configured/);
  process.env.INTELLIGENCE_TOKEN_ENCRYPTION_KEY = Buffer.alloc(16, 1).toString("base64");
  assert.throws(() => encryptSecret("x"), /32 bytes/);
});

test("helpers: sha256, randomToken, constant-time compare", () => {
  assert.equal(sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.match(randomToken(), /^[\w-]{43}$/);
  assert.notEqual(randomToken(), randomToken());
  assert.equal(safeEqual("same", "same"), true);
  assert.equal(safeEqual("same", "diff"), false);
  assert.equal(safeEqual("short", "longer"), false);
});
