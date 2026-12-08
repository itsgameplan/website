import { strict as assert } from "node:assert";
import { after, before, describe, test } from "node:test";
import { generateKeyPair, SignJWT, UnsecuredJWT, type CryptoKey } from "jose";
import "../helpers/no-db";
import { parsePushBody, PushAuthError, setPushKeysForTests, verifyPushRequest } from "@/lib/intelligence/pubsub";
import { historyIdGreater } from "@/lib/intelligence/gmail-client";

const AUD = "https://gameplan.example/api/integrations/gmail/push";
const SA = "gmail-push@gameplan-test.iam.gserviceaccount.example";
const envelope = (data: string, messageId: unknown = "msg-1") => ({ message: { data: Buffer.from(data).toString("base64"), messageId }, subscription: "projects/x/subscriptions/y" });

describe("parsePushBody", () => {
  test("keeps historyId as an exact string beyond 2^53 (quoted or not)", () => {
    const huge = "18446744073709551617";
    assert.equal(parsePushBody(envelope(`{"emailAddress":"PM1@GamePlan.example","historyId":${huge}}`))?.historyId, huge);
    assert.equal(parsePushBody(envelope(`{"emailAddress":"pm1@gameplan.example","historyId":"${huge}"}`))?.historyId, huge);
    assert.notEqual(String(JSON.parse(`{"h":${huge}}`).h), huge, "JSON.parse would have lost precision");
    assert.deepEqual(parsePushBody(envelope(`{"emailAddress":"PM1@GamePlan.example","historyId":123}`)), { messageId: "msg-1", emailAddress: "pm1@gameplan.example", historyId: "123" });
  });

  test("accepts message_id, rejects malformed envelopes", () => {
    assert.equal(parsePushBody({ message: { data: Buffer.from(`{"emailAddress":"a@b.example","historyId":1}`).toString("base64"), message_id: "m2" } })?.messageId, "m2");
    assert.equal(parsePushBody(null), null);
    assert.equal(parsePushBody({}), null);
    assert.equal(parsePushBody(envelope(`{"emailAddress":"a@b.example","historyId":1}`, 42)), null);
    assert.equal(parsePushBody(envelope(`{"emailAddress":"a@b.example","historyId":1}`, "x".repeat(201))), null);
    assert.equal(parsePushBody(envelope(`{"historyId":1}`)), null);
    assert.equal(parsePushBody(envelope(`{"emailAddress":"a@b.example","historyId":"abc"}`)), null);
    assert.equal(parsePushBody(envelope("not json at all")), null);
  });
});

describe("verifyPushRequest", () => {
  let key: CryptoKey, otherKey: CryptoKey;
  before(async () => {
    const pair = await generateKeyPair("RS256");
    key = pair.privateKey;
    otherKey = (await generateKeyPair("RS256")).privateKey;
    setPushKeysForTests(async () => pair.publicKey);
    process.env.GMAIL_PUSH_AUDIENCE = AUD;
    process.env.GMAIL_PUSH_SERVICE_ACCOUNT = SA;
  });
  after(() => { setPushKeysForTests(null); delete process.env.GMAIL_PUSH_AUDIENCE; delete process.env.GMAIL_PUSH_SERVICE_ACCOUNT; });

  const sign = (claims: Record<string, unknown> = {}, opts: { aud?: string; iss?: string; exp?: number | string; signer?: CryptoKey } = {}) =>
    new SignJWT({ email: SA, email_verified: true, ...claims }).setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(opts.iss ?? "https://accounts.google.com").setAudience(opts.aud ?? AUD).setIssuedAt().setExpirationTime(opts.exp ?? "5m").sign(opts.signer ?? key);
  const rejects = async (authorization: string | null, re: RegExp) => {
    await assert.rejects(verifyPushRequest(authorization), (e: unknown) => e instanceof PushAuthError && e.status === 401 && re.test((e as Error).message));
  };

  test("a Google-signed token for our audience and service account is accepted", async () => {
    const payload = await verifyPushRequest(`Bearer ${await sign()}`);
    assert.equal(payload.email, SA);
  });

  test("wrong audience, wrong issuer, wrong service account or unverified email are rejected", async () => {
    await rejects(`Bearer ${await sign({}, { aud: "https://evil.example/push" })}`, /Invalid push token/);
    await rejects(`Bearer ${await sign({}, { iss: "https://issuer.example" })}`, /Invalid push token/);
    await rejects(`Bearer ${await sign({ email: "attacker@evil.example" })}`, /Unexpected push identity/);
    await rejects(`Bearer ${await sign({ email_verified: false })}`, /Unexpected push identity/);
  });

  test("unsigned, forged, expired or missing tokens are rejected", async () => {
    const unsigned = new UnsecuredJWT({ email: SA, email_verified: true }).setIssuer("https://accounts.google.com").setAudience(AUD).setExpirationTime("5m").encode();
    await rejects(`Bearer ${unsigned}`, /Missing bearer token/);
    const [h, p] = (await sign()).split(".");
    await rejects(`Bearer ${h}.${p}.AAAA`, /Invalid push token/);
    await rejects(`Bearer ${await sign({}, { signer: otherKey })}`, /Invalid push token/);
    await rejects(`Bearer ${await sign({}, { exp: Math.floor(Date.now() / 1000) - 120 })}`, /Invalid push token/);
    await rejects(null, /Missing bearer token/);
    await rejects("Basic abc", /Missing bearer token/);
  });

  test("not configured → rejected before any token check", async () => {
    delete process.env.GMAIL_PUSH_AUDIENCE;
    await rejects(`Bearer ${await sign()}`, /not configured/);
    process.env.GMAIL_PUSH_AUDIENCE = AUD;
  });
});

describe("historyIdGreater", () => {
  test("compares huge ids exactly, without Number()", () => {
    assert.equal(historyIdGreater("9007199254740993", "9007199254740992"), true, "Number() would call these equal");
    assert.equal(Number("9007199254740993") > Number("9007199254740992"), false);
    assert.equal(historyIdGreater("18446744073709551616", "18446744073709551615"), true);
    assert.equal(historyIdGreater("18446744073709551615", "18446744073709551616"), false);
    assert.equal(historyIdGreater("100", "100"), false);
    assert.equal(historyIdGreater("99", "100"), false, "numeric, not lexicographic");
    assert.equal(historyIdGreater("100", null), true);
    assert.equal(historyIdGreater("100", undefined), true);
    assert.equal(historyIdGreater("1e3", "5"), false, "non-numeric ids are never treated as newer");
  });
});
