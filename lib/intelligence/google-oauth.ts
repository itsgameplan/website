import { createHash } from "node:crypto";
import { pool } from "@/lib/db";
import { decryptSecret, encryptSecret, keyVersion, randomToken, sha256 } from "@/lib/intelligence/crypto";
import { intelligenceFlags, FeatureDisabledError } from "@/lib/intelligence/flags";

/**
 * Per-member Google OAuth 2.0 (authorization code + PKCE, server side). Separate from GamePlan login:
 * the Google account grants Gmail read access to this member's own connection, and, only if the member asks for it
 * when they first reply from the Messages page, gmail.send for replies they write and send themselves.
 * Tokens are encrypted at rest (crypto.ts) and never returned to the browser or logged.
 */
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const REQUIRED_SCOPES = ["openid", "email", GMAIL_SCOPE];
/** Requested incrementally, only when a member chooses to send replies from GamePlan. Never used automatically. */
export const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const hasSendScope = (scopes: string[] | null | undefined) => Boolean(scopes?.includes(SEND_SCOPE));
/** Pages Google may return the member to after consent (anything else falls back to Email settings). */
const RETURN_PATHS = ["/admin/settings/email", "/admin"];
const safeReturn = (path: string | null | undefined) => (path && RETURN_PATHS.includes(path) ? path : "/admin/settings/email");
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const STATE_TTL_MS = 10 * 60_000;

export class OAuthError extends Error {
  constructor(message: string, public status = 400, public code = "oauth_error") { super(message); }
}

export type Fetch = typeof fetch;
let fetchImpl: Fetch = (...args) => fetch(...args);
/** Tests replace Google with a fake; production uses global fetch. */
export function setGoogleFetchForTests(f: Fetch | null) { fetchImpl = f ?? ((...args) => fetch(...args)); }
export const googleFetch: Fetch = (...args) => fetchImpl(...args);

function config() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID, clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET, redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) throw new OAuthError("Google OAuth is not configured.", 503, "not_configured");
  return { clientId, clientSecret, redirectUri };
}

/**
 * Step 1: creates a single-use state bound to this member + PKCE verifier, returns Google's consent URL.
 * opts.send adds gmail.send (incremental consent, keeping the read scope); it needs the send flag.
 */
export async function startAuthorization(userId: string, loginHint?: string, opts: { send?: boolean; returnTo?: string } = {}) {
  const flags = intelligenceFlags();
  if (!flags.gmail) throw new FeatureDisabledError("Gmail integration");
  if (opts.send && !flags.gmailSend) throw new FeatureDisabledError("Sending from Gmail");
  const { clientId, redirectUri } = config();
  const state = randomToken(32);
  const verifier = randomToken(48);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  // reconnecting keeps a send permission the member already gave, so a plain reconnect doesn't silently drop it
  const had = opts.send ? null : (await pool.query<{ granted_scopes: string[] | null }>(`SELECT granted_scopes FROM email_connection WHERE user_id=$1 AND provider='GMAIL'`, [userId])).rows[0];
  const withSend = Boolean(opts.send) || (flags.gmailSend && hasSendScope(had?.granted_scopes));
  await pool.query(`DELETE FROM email_oauth_state WHERE expires_at < now() OR user_id=$1`, [userId]);
  await pool.query(`INSERT INTO email_oauth_state(state_hash,user_id,code_verifier_ciphertext,expires_at,wants_send,return_to) VALUES($1,$2,$3,$4,$5,$6)`,
    [sha256(state), userId, encryptSecret(verifier, `pkce:${userId}`), new Date(Date.now() + STATE_TTL_MS), Boolean(opts.send), safeReturn(opts.returnTo)]);
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: (withSend ? [...REQUIRED_SCOPES, SEND_SCOPE] : REQUIRED_SCOPES).join(" "),
    access_type: "offline", prompt: "consent", include_granted_scopes: withSend ? "true" : "false",
    state, code_challenge: challenge, code_challenge_method: "S256", ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  return url.toString();
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string; error?: string };

function idTokenClaims(idToken: string | undefined): { sub?: string; email?: string; email_verified?: boolean } {
  // received directly from Google's token endpoint over TLS, so the payload is trusted without a signature check
  // (OpenID Connect Core 3.1.3.7); it is only used for the connected address shown to the member.
  if (!idToken) return {};
  try { return JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")); } catch { return {}; }
}

/**
 * Step 2 (callback): validates state (single use, unexpired, same signed-in member), exchanges the code with the
 * PKCE verifier, checks the granted scopes, and stores encrypted tokens on the member's own connection.
 */
export async function completeAuthorization(userId: string, params: URLSearchParams) {
  if (!intelligenceFlags().gmail) throw new FeatureDisabledError("Gmail integration");
  const error = params.get("error");
  const state = params.get("state") ?? "";
  const code = params.get("code") ?? "";
  if (!/^[\w-]{20,200}$/.test(state)) throw new OAuthError("Invalid OAuth state.", 400, "invalid_state");
  const claimed = await pool.query<{ user_id: string; code_verifier_ciphertext: string; wants_send: boolean; return_to: string | null }>(
    `UPDATE email_oauth_state SET consumed_at=now() WHERE state_hash=$1 AND consumed_at IS NULL AND expires_at > now() RETURNING user_id, code_verifier_ciphertext, wants_send, return_to`, [sha256(state)]);
  const row = claimed.rows[0];
  if (!row) throw new OAuthError("This connection link expired or was already used. Start again.", 400, "invalid_state");
  if (row.user_id !== userId) throw new OAuthError("This connection was started by a different account.", 403, "state_user_mismatch");
  if (error) throw new OAuthError(error === "access_denied" ? "Google access was not granted." : "Google returned an error.", 400, error === "access_denied" ? "access_denied" : "google_error");
  if (!code || code.length > 2048) throw new OAuthError("Missing authorization code.", 400, "missing_code");
  const verifier = decryptSecret(row.code_verifier_ciphertext, `pkce:${userId}`);
  const { clientId, clientSecret, redirectUri } = config();
  const res = await googleFetch(TOKEN_URL, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier }),
  });
  const token = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !token.access_token) throw new OAuthError("Google did not accept the authorization.", 502, "token_exchange_failed");
  const scopes = (token.scope ?? "").split(/\s+/).filter(Boolean);
  if (!scopes.includes(GMAIL_SCOPE)) throw new OAuthError("Gmail read access was not granted. Tick the Gmail permission and try again.", 400, "scope_missing");
  const claims = idTokenClaims(token.id_token);
  const existing = await pool.query<{ refresh_token_ciphertext: string | null }>(`SELECT refresh_token_ciphertext FROM email_connection WHERE user_id=$1 AND provider='GMAIL'`, [userId]);
  const refresh = token.refresh_token ? encryptSecret(token.refresh_token, `refresh:${userId}`) : existing.rows[0]?.refresh_token_ciphertext ?? null;
  if (!refresh) throw new OAuthError("Google did not return offline access. Remove GamePlan from your Google account permissions and connect again.", 400, "no_refresh_token");
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO email_connection(user_id,provider,google_subject,email_address,status,granted_scopes,refresh_token_ciphertext,access_token_ciphertext,access_token_expires_at,token_key_version,connected_at,disconnected_at,last_error,last_error_at)
    VALUES($1,'GMAIL',$2,$3,'ACTIVE',$4,$5,$6,$7,$8,now(),NULL,NULL,NULL)
    ON CONFLICT(user_id,provider) DO UPDATE SET google_subject=EXCLUDED.google_subject,email_address=EXCLUDED.email_address,status='ACTIVE',granted_scopes=EXCLUDED.granted_scopes,
      refresh_token_ciphertext=EXCLUDED.refresh_token_ciphertext,access_token_ciphertext=EXCLUDED.access_token_ciphertext,access_token_expires_at=EXCLUDED.access_token_expires_at,
      token_key_version=EXCLUDED.token_key_version,connected_at=now(),disconnected_at=NULL,last_error=NULL,last_error_at=NULL,updated_at=now()
    RETURNING id`,
    [userId, claims.sub ?? null, claims.email?.toLowerCase() ?? null, scopes, refresh, encryptSecret(token.access_token, `access:${userId}`), new Date(Date.now() + (token.expires_in ?? 3600) * 1000), keyVersion()]);
  const connectionId = rows[0].id;
  await pool.query(`INSERT INTO email_sync_preference(connection_id) VALUES($1) ON CONFLICT DO NOTHING`, [connectionId]);
  await pool.query(`INSERT INTO email_sync_state(connection_id) VALUES($1) ON CONFLICT DO NOTHING`, [connectionId]);
  return { connectionId, email: claims.email ?? null, returnTo: safeReturn(row.return_to), sendRequested: row.wants_send, sendGranted: scopes.includes(SEND_SCOPE) };
}

/** Google said the token lacks a scope we thought it had (e.g. send was removed at Google): forget it locally. */
export async function dropScope(connectionId: string, scope: string) {
  await pool.query(`UPDATE email_connection SET granted_scopes=array_remove(granted_scopes,$2), updated_at=now() WHERE id=$1`, [connectionId, scope]);
}

/** Marks a connection as needing the member to reconnect (revoked/expired refresh token) and tells them once. */
export async function markNeedsReconnect(connectionId: string, reason: string) {
  const { rows } = await pool.query<{ user_id: string; was: string }>(
    `UPDATE email_connection c SET status='NEEDS_RECONNECT', last_error=$2, last_error_at=now(), access_token_ciphertext=NULL, updated_at=now()
     FROM (SELECT id, status AS was FROM email_connection WHERE id=$1) old WHERE c.id=old.id RETURNING c.user_id, old.was`, [connectionId, reason.slice(0, 300)]);
  if (rows[0] && rows[0].was !== "NEEDS_RECONNECT") {
    const { notifyUser } = await import("@/lib/intelligence/notify");
    await notifyUser(rows[0].user_id, null, "GMAIL_RECONNECT", "Reconnect Gmail: GamePlan can no longer read your mailbox", "/admin/settings/email");
  }
}

/** Returns a valid access token for the connection, refreshing it when needed. Server-only. */
export async function accessTokenFor(connectionId: string): Promise<string> {
  const { rows } = await pool.query<{ user_id: string; status: string; refresh_token_ciphertext: string | null; access_token_ciphertext: string | null; access_token_expires_at: Date | null }>(
    // a disabled staff account's mailbox is never used, whatever its connection status
    `SELECT c.user_id,c.status,c.refresh_token_ciphertext,c.access_token_ciphertext,c.access_token_expires_at FROM email_connection c
     JOIN app_user_role ur ON ur.user_id=c.user_id AND ur.disabled_at IS NULL WHERE c.id=$1`, [connectionId]);
  const c = rows[0];
  if (!c || c.status !== "ACTIVE" || !c.refresh_token_ciphertext) throw new OAuthError("Gmail is not connected.", 409, "not_connected");
  if (c.access_token_ciphertext && c.access_token_expires_at && c.access_token_expires_at.getTime() - Date.now() > 60_000) {
    return decryptSecret(c.access_token_ciphertext, `access:${c.user_id}`);
  }
  const { clientId, clientSecret } = config();
  const res = await googleFetch(TOKEN_URL, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token", refresh_token: decryptSecret(c.refresh_token_ciphertext, `refresh:${c.user_id}`) }),
  });
  const token = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !token.access_token) {
    // only invalid_grant means the member's grant is gone; invalid_client etc. is our configuration, not theirs
    if (token.error === "invalid_grant") {
      await markNeedsReconnect(connectionId, "Google refused the stored authorization (revoked or expired).");
      throw new OAuthError("Gmail access was revoked. Reconnect to resume syncing.", 409, "revoked");
    }
    if (token.error === "invalid_client" || token.error === "unauthorized_client") throw new OAuthError("Google rejected the app's OAuth client configuration.", 502, "not_configured");
    throw new OAuthError("Google token refresh failed.", 502, "refresh_failed");
  }
  await pool.query(`UPDATE email_connection SET access_token_ciphertext=$2, access_token_expires_at=$3, updated_at=now() WHERE id=$1`,
    [connectionId, encryptSecret(token.access_token, `access:${c.user_id}`), new Date(Date.now() + (token.expires_in ?? 3600) * 1000)]);
  return token.access_token;
}

/** Revokes the grant at Google (best effort) and wipes tokens. Optionally deletes all synced mail. */
export async function disconnect(userId: string, deleteData: boolean) {
  const { rows } = await pool.query<{ id: string; refresh_token_ciphertext: string | null }>(`SELECT id,refresh_token_ciphertext FROM email_connection WHERE user_id=$1 AND provider='GMAIL'`, [userId]);
  const c = rows[0];
  if (!c) return { disconnected: false };
  try {
    // stop push notifications for this mailbox (best effort; revoking the grant below also ends access)
    const access = await accessTokenFor(c.id);
    await googleFetch("https://gmail.googleapis.com/gmail/v1/users/me/stop", { method: "POST", headers: { Authorization: `Bearer ${access}` } });
  } catch { /* not active, already revoked, or Google unavailable */ }
  if (c.refresh_token_ciphertext) {
    try {
      const token = decryptSecret(c.refresh_token_ciphertext, `refresh:${userId}`);
      await googleFetch(REVOKE_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }) });
    } catch { /* revocation is best effort; tokens are wiped below regardless */ }
  }
  await pool.query(`UPDATE email_connection SET status='DISCONNECTED', refresh_token_ciphertext=NULL, access_token_ciphertext=NULL, access_token_expires_at=NULL, disconnected_at=now(), updated_at=now() WHERE id=$1`, [c.id]);
  await pool.query(`UPDATE intelligence_job SET status='CANCELLED', updated_at=now() WHERE connection_id=$1 AND status IN ('QUEUED','RUNNING')`, [c.id]);
  await pool.query(`UPDATE email_sync_state SET history_id=NULL, watch_expiration=NULL, backfill_status='IDLE', backfill_page_token=NULL, updated_at=now() WHERE connection_id=$1`, [c.id]);
  if (deleteData) {
    const { deleteConnectionData } = await import("@/lib/intelligence/retention");
    await deleteConnectionData(c.id);
  }
  return { disconnected: true };
}
