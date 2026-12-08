import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addProject, addThread, addUser, enableAll } from "../helpers/seed";
import { addLiveConnection, addSuggestion, asJson, count, FakeGoogle, fakeIdToken } from "../helpers/intel";

/**
 * OAuth start → callback against a fake Google token endpoint that enforces PKCE, token refresh, revocation
 * handling and disconnect. Tokens are synthetic; the database must never hold them in plaintext.
 */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let google: FakeGoogle;
const REFRESH = "1//synthetic-refresh-token-PLAINTEXT";
const ACCESS = "ya29.synthetic-access-token-PLAINTEXT";
const challenges = new Map<string, string>(); // state → code_challenge

async function oauth() { return import("@/lib/intelligence/google-oauth"); }
async function start(userId: string) {
  const url = new URL(await (await oauth()).startAuthorization(userId));
  challenges.set(url.searchParams.get("state")!, url.searchParams.get("code_challenge")!);
  return url;
}
const callback = (state: string, extra: Record<string, string> = {}) => new URLSearchParams({ state, code: "4/synthetic-code", scope: "email openid https://www.googleapis.com/auth/gmail.readonly", ...extra });

before(async () => {
  enableAll();
  db = await installTestDatabase();
  for (const [id, role] of [["alice", "PROJECT_MANAGER"], ["bob", "MEMBER"], ["carol", "MEMBER"], ["dave", "MEMBER"], ["erin", "MEMBER"]] as const) await addUser(db.pool, id, role);
});
after(async () => { (await oauth()).setGoogleFetchForTests(null); await db.db.close(); });
beforeEach(async () => {
  google = new FakeGoogle();
  let lastVerifier = "";
  google.token = (p) => {
    if (p.get("grant_type") === "authorization_code") {
      lastVerifier = p.get("code_verifier") ?? "";
      const challenge = createHash("sha256").update(lastVerifier).digest("base64url");
      if (![...challenges.values()].includes(challenge)) return { status: 400, body: { error: "invalid_grant", error_description: "PKCE mismatch" } };
      if (p.get("client_secret") !== "test-secret" || p.get("code") !== "4/synthetic-code") return { status: 400, body: { error: "invalid_client" } };
      return { status: 200, body: { access_token: ACCESS, refresh_token: REFRESH, expires_in: 3599, scope: "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.readonly", id_token: fakeIdToken({ sub: "1234567890", email: "Alice.Mailbox@Studio.Example", email_verified: true }) } };
    }
    return { status: 200, body: { access_token: "ya29.refreshed", expires_in: 3600 } };
  };
  (await oauth()).setGoogleFetchForTests(google.fetch);
});

describe("authorization code flow", () => {
  test("start: PKCE S256, offline access, read-only Gmail scope, state stored only as a hash", async () => {
    const url = await start("alice");
    assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    const q = url.searchParams;
    assert.equal(q.get("client_id"), "test-client.apps.googleusercontent.com");
    assert.equal(q.get("code_challenge_method"), "S256");
    assert.equal(q.get("access_type"), "offline");
    assert.equal(q.get("response_type"), "code");
    assert.deepEqual(q.get("scope")!.split(" "), ["openid", "email", "https://www.googleapis.com/auth/gmail.readonly"]);
    assert.ok(!/gmail\.(modify|send|compose)|mail\.google\.com/.test(q.get("scope")!));
    const state = q.get("state")!;
    const rows = (await db.pool.query(`SELECT state_hash, code_verifier_ciphertext, expires_at FROM email_oauth_state WHERE user_id='alice'`)).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].state_hash, createHash("sha256").update(state).digest("hex"));
    assert.match(String(rows[0].code_verifier_ciphertext), /^v1\./);
    assert.ok((rows[0].expires_at as Date).getTime() - Date.now() <= 10 * 60_000);
  });

  test("callback: exchanges the code with the verifier, stores tokens encrypted, connected address from the id token", async () => {
    const url = await start("alice");
    const { completeAuthorization } = await oauth();
    const res = await completeAuthorization("alice", callback(url.searchParams.get("state")!));
    assert.equal(res.email, "Alice.Mailbox@Studio.Example");
    const c = (await db.pool.query(`SELECT * FROM email_connection WHERE id=$1`, [res.connectionId])).rows[0];
    assert.equal(c.status, "ACTIVE");
    assert.equal(c.email_address, "alice.mailbox@studio.example");
    assert.equal(c.google_subject, "1234567890");
    assert.ok((c.granted_scopes as string[]).includes("https://www.googleapis.com/auth/gmail.readonly"));
    // refresh + access tokens are encrypted at rest: no column (or the whole row) contains the plaintext
    const raw = JSON.stringify(c);
    assert.ok(!raw.includes(REFRESH) && !raw.includes("PLAINTEXT"), "plaintext token found in email_connection");
    assert.match(String(c.refresh_token_ciphertext), /^v1\./);
    const { decryptSecret } = await import("@/lib/intelligence/crypto");
    assert.equal(decryptSecret(String(c.refresh_token_ciphertext), "refresh:alice"), REFRESH);
    assert.equal(decryptSecret(String(c.access_token_ciphertext), "access:alice"), ACCESS);
    assert.throws(() => decryptSecret(String(c.refresh_token_ciphertext), "refresh:bob"), "bound to its owner");
    // defaults: nothing imported, AI and sharing off
    const prefs = (await db.pool.query(`SELECT * FROM email_sync_preference WHERE connection_id=$1`, [res.connectionId])).rows[0];
    assert.deepEqual([prefs.label_ids, prefs.approved_domains, prefs.approved_addresses, prefs.allow_ai_processing, prefs.allow_project_sharing], [[], [], [], false, false]);
    assert.equal(await count(db.pool, `SELECT count(*) FROM email_sync_state WHERE connection_id=$1`, [res.connectionId]), 1);
    // the verifier sent to Google matched the challenge in the consent URL
    const exchange = google.calls.find((x) => x.url.pathname === "/token")!;
    assert.equal(createHash("sha256").update(new URLSearchParams(exchange.body).get("code_verifier")!).digest("base64url"), url.searchParams.get("code_challenge"));
  });

  test("state is single use", async () => {
    const state = (await start("bob")).searchParams.get("state")!;
    const { completeAuthorization } = await oauth();
    await completeAuthorization("bob", callback(state));
    await assert.rejects(completeAuthorization("bob", callback(state)), (e: { code?: string }) => e.code === "invalid_state");
  });

  test("expired state is refused", async () => {
    const state = (await start("carol")).searchParams.get("state")!;
    await db.pool.query(`UPDATE email_oauth_state SET expires_at=now() - interval '1 second' WHERE user_id='carol'`);
    await assert.rejects((await oauth()).completeAuthorization("carol", callback(state)), (e: { code?: string }) => e.code === "invalid_state");
    assert.equal(google.count(/\/token/), 0, "no code exchange with an expired state");
  });

  test("another member's state is refused (and burnt)", async () => {
    const state = (await start("dave")).searchParams.get("state")!;
    const { completeAuthorization } = await oauth();
    await assert.rejects(completeAuthorization("erin", callback(state)), (e: { code?: string; status?: number }) => e.code === "state_user_mismatch" && e.status === 403);
    await assert.rejects(completeAuthorization("dave", callback(state)), (e: { code?: string }) => e.code === "invalid_state");
    assert.equal(await count(db.pool, `SELECT count(*) FROM email_connection WHERE user_id IN ('dave','erin')`), 0);
  });

  test("missing Gmail scope, denied consent, malformed state, no refresh token", async () => {
    const { completeAuthorization } = await oauth();
    google.token = () => ({ status: 200, body: { access_token: ACCESS, refresh_token: REFRESH, expires_in: 3600, scope: "openid email" } });
    let state = (await start("erin")).searchParams.get("state")!;
    await assert.rejects(completeAuthorization("erin", callback(state)), (e: { code?: string }) => e.code === "scope_missing");
    assert.equal(await count(db.pool, `SELECT count(*) FROM email_connection WHERE user_id='erin'`), 0);

    state = (await start("erin")).searchParams.get("state")!;
    await assert.rejects(completeAuthorization("erin", new URLSearchParams({ state, error: "access_denied" })), (e: { code?: string }) => e.code === "access_denied");

    await assert.rejects(completeAuthorization("erin", new URLSearchParams({ state: "short", code: "x" })), (e: { code?: string }) => e.code === "invalid_state");

    google.token = () => ({ status: 200, body: { access_token: ACCESS, expires_in: 3600, scope: "https://www.googleapis.com/auth/gmail.readonly" } });
    state = (await start("erin")).searchParams.get("state")!;
    await assert.rejects(completeAuthorization("erin", callback(state)), (e: { code?: string }) => e.code === "no_refresh_token");

    google.token = () => ({ status: 400, body: { error: "invalid_grant" } });
    state = (await start("erin")).searchParams.get("state")!;
    await assert.rejects(completeAuthorization("erin", callback(state)), (e: { code?: string }) => e.code === "token_exchange_failed");
    assert.equal(await count(db.pool, `SELECT count(*) FROM email_connection WHERE user_id='erin'`), 0);
  });

  test("feature flag off → the flow is unavailable", async () => {
    process.env.GMAIL_INTEGRATION_ENABLED = "false";
    try { await assert.rejects((await oauth()).startAuthorization("alice"), /not enabled/); }
    finally { enableAll(); }
  });
});

describe("tokens after connect", () => {
  test("access token is reused while valid and refreshed (encrypted) when it expires", async () => {
    await addUser(db.pool, "frank", "MEMBER");
    const conn = await addLiveConnection(db.pool, "frank", {}, { accessToken: "ya29.cached", refreshToken: "1//frank-refresh" });
    const { accessTokenFor } = await oauth();
    assert.equal(await accessTokenFor(conn), "ya29.cached");
    assert.equal(google.count(/\/token/), 0);
    await db.pool.query(`UPDATE email_connection SET access_token_expires_at=now() + interval '30 seconds' WHERE id=$1`, [conn]);
    assert.equal(await accessTokenFor(conn), "ya29.refreshed", "refreshed within the 60s safety margin");
    const sent = new URLSearchParams(google.calls.find((c) => c.url.pathname === "/token")!.body);
    assert.deepEqual([sent.get("grant_type"), sent.get("refresh_token")], ["refresh_token", "1//frank-refresh"]);
    const row = (await db.pool.query(`SELECT access_token_ciphertext, access_token_expires_at FROM email_connection WHERE id=$1`, [conn])).rows[0];
    assert.ok(!String(row.access_token_ciphertext).includes("refreshed"));
    assert.ok((row.access_token_expires_at as Date).getTime() > Date.now() + 50 * 60_000);
    assert.equal(await accessTokenFor(conn), "ya29.refreshed");
    assert.equal(google.count(/\/token/), 1, "cached after refresh");
  });

  test("invalid_grant → NEEDS_RECONNECT, access token wiped, exactly one notification", async () => {
    await addUser(db.pool, "gina", "MEMBER");
    const conn = await addLiveConnection(db.pool, "gina", {}, { expiresInMs: -1000 });
    google.token = () => ({ status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } });
    const { accessTokenFor, markNeedsReconnect } = await oauth();
    await assert.rejects(accessTokenFor(conn), (e: { code?: string; status?: number }) => e.code === "revoked" && e.status === 409);
    const c = (await db.pool.query(`SELECT status, access_token_ciphertext, refresh_token_ciphertext, last_error FROM email_connection WHERE id=$1`, [conn])).rows[0];
    assert.equal(c.status, "NEEDS_RECONNECT");
    assert.equal(c.access_token_ciphertext, null);
    assert.ok(c.refresh_token_ciphertext, "kept so a reconnect can replace it");
    assert.ok(!String(c.last_error).includes("1//"));
    await assert.rejects(accessTokenFor(conn), (e: { code?: string }) => e.code === "not_connected");
    await markNeedsReconnect(conn, "again");
    assert.equal(await count(db.pool, `SELECT count(*) FROM project_notification WHERE user_id='gina' AND kind='GMAIL_RECONNECT'`), 1);
    assert.equal(google.count(/\/token/), 1, "a broken connection does not keep calling Google");
  });

  test("a transient refresh failure is not treated as revocation", async () => {
    await addUser(db.pool, "hank", "MEMBER");
    const conn = await addLiveConnection(db.pool, "hank", {}, { expiresInMs: -1000 });
    google.token = () => ({ status: 503, body: {} });
    await assert.rejects((await oauth()).accessTokenFor(conn), (e: { code?: string }) => e.code === "refresh_failed");
    assert.equal((await db.pool.query(`SELECT status FROM email_connection WHERE id=$1`, [conn])).rows[0].status, "ACTIVE");
  });
});

describe("disconnect", () => {
  test("revokes at Google, wipes tokens, cancels jobs; deleteData removes synced mail and scrubs suggestion evidence", async () => {
    const { pool } = db;
    await addUser(pool, "ivy", "PROJECT_MANAGER");
    const project = await addProject(pool, "disc-2026", "Disconnect Test", "Client", [{ id: "ivy", canEdit: true }]);
    const conn = await addLiveConnection(pool, "ivy", {}, { refreshToken: "1//ivy-refresh" });
    const { threadId } = await addThread(pool, conn, [{ from: "pat@client.example", subject: "Brief", body: "Here is the brief." }]);
    const pending = await addSuggestion(pool, project, { type: "ADD_PROJECT_NOTE", threadId, evidence: [{ emailRef: "E1", messageId: "1", quote: "Here is the brief." }] });
    const applied = await addSuggestion(pool, project, { type: "ADD_PROJECT_NOTE", threadId, status: "APPLIED", evidence: [{ emailRef: "E1", messageId: "1", quote: "Here is the brief." }] });
    await pool.query(`INSERT INTO intelligence_job(kind,connection_id) VALUES('GMAIL_INCREMENTAL',$1)`, [conn]);
    await pool.query(`INSERT INTO project_matching_rule(project_id,owner_user_id,kind,value) VALUES(NULL,'ivy','IGNORE_DOMAIN','spam.example')`);

    const { disconnect } = await oauth();
    assert.deepEqual(await disconnect("ivy", true), { disconnected: true });
    const revoke = google.calls.find((c) => c.url.pathname === "/revoke");
    assert.equal(new URLSearchParams(revoke!.body).get("token"), "1//ivy-refresh");
    const c = (await pool.query(`SELECT status, refresh_token_ciphertext, access_token_ciphertext FROM email_connection WHERE id=$1`, [conn])).rows[0];
    assert.deepEqual(c, { status: "DISCONNECTED", refresh_token_ciphertext: null, access_token_ciphertext: null });
    assert.equal(await count(pool, `SELECT count(*) FROM email_thread WHERE connection_id=$1`, [conn]), 0);
    assert.equal(await count(pool, `SELECT count(*) FROM email_message WHERE connection_id=$1`, [conn]), 0);
    assert.equal(await count(pool, `SELECT count(*) FROM intelligence_job WHERE connection_id=$1 AND status='QUEUED'`, [conn]), 0);
    assert.equal(await count(pool, `SELECT count(*) FROM project_matching_rule WHERE owner_user_id='ivy'`), 0);
    const s = (await pool.query(`SELECT id, status, evidence, thread_id FROM ai_project_suggestion WHERE id = ANY($1::bigint[]) ORDER BY id`, [[pending, applied]])).rows;
    assert.deepEqual(s.map((r) => [r.status, asJson(r.evidence)]), [["DISMISSED", []], ["APPLIED", []]], "audit trail kept, quotes gone");
    assert.deepEqual(await disconnect("nobody", true), { disconnected: false });
  });

  test("without deleteData the mail stays (owner-only) and revocation failures do not block disconnect", async () => {
    const { pool } = db;
    await addUser(pool, "jay", "MEMBER");
    const conn = await addLiveConnection(pool, "jay");
    await addThread(pool, conn, [{ from: "pat@client.example", subject: "Keep", body: "Keep me." }]);
    google.fetch = async () => { throw new Error("network down"); };
    (await oauth()).setGoogleFetchForTests(google.fetch);
    assert.deepEqual(await (await oauth()).disconnect("jay", false), { disconnected: true });
    assert.equal(await count(pool, `SELECT count(*) FROM email_thread WHERE connection_id=$1`, [conn]), 1);
    assert.equal((await pool.query(`SELECT status FROM email_connection WHERE id=$1`, [conn])).rows[0].status, "DISCONNECTED");
  });
});
