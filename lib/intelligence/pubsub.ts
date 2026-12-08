import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

/**
 * Verifies Google Cloud Pub/Sub push requests: the Authorization bearer is a Google-signed OIDC token whose
 * audience must equal GMAIL_PUSH_AUDIENCE and whose email must be the configured push service account.
 * Anything else is rejected before the body is read.
 */
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
let jwks: JWTVerifyGetKey | null = null;
export function setPushKeysForTests(keys: JWTVerifyGetKey | null) { jwks = keys; }
const keys = () => (jwks ??= createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")));

export class PushAuthError extends Error { status = 401 as const; }

export async function verifyPushRequest(authorization: string | null) {
  const audience = process.env.GMAIL_PUSH_AUDIENCE, account = process.env.GMAIL_PUSH_SERVICE_ACCOUNT;
  if (!audience || !account) throw new PushAuthError("Push sync is not configured.");
  const token = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/.exec(authorization ?? "")?.[1];
  if (!token) throw new PushAuthError("Missing bearer token.");
  try {
    const { payload } = await jwtVerify(token, keys(), { issuer: GOOGLE_ISSUERS, audience, clockTolerance: 30 });
    if (payload.email !== account || payload.email_verified !== true) throw new PushAuthError("Unexpected push identity.");
    return payload;
  } catch (error) {
    if (error instanceof PushAuthError) throw error;
    throw new PushAuthError("Invalid push token.");
  }
}

/** Pub/Sub envelope → Gmail notification { emailAddress, historyId (string) }. */
export function parsePushBody(body: unknown): { messageId: string; emailAddress: string; historyId: string } | null {
  const message = (body as { message?: { data?: string; messageId?: string; message_id?: string } })?.message;
  const messageId = message?.messageId ?? message?.message_id;
  if (!message?.data || typeof messageId !== "string" || messageId.length > 200) return null;
  try {
    // parse historyId as text: it can exceed Number.MAX_SAFE_INTEGER
    const raw = Buffer.from(message.data, "base64").toString("utf8");
    const email = /"emailAddress"\s*:\s*"([^"]{3,320})"/.exec(raw)?.[1];
    const history = /"historyId"\s*:\s*"?(\d{1,30})"?/.exec(raw)?.[1];
    if (!email || !history) return null;
    return { messageId, emailAddress: email.toLowerCase(), historyId: history };
  } catch { return null; }
}
