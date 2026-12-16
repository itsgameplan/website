import { strict as assert } from "node:assert";
import { after, before, describe, test } from "node:test";
import { generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addMilestone, addProject, addUser, enableAll, shareThread } from "../helpers/seed";
import { addLiveConnection, count, gmailMessage } from "../helpers/intel";

/**
 * The same client email in two members' mailboxes (same Message-ID / fingerprint) and Pub/Sub push delivery dedupe.
 */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let project: string, connA: string, connB: string;

before(async () => {
  enableAll();
  db = await installTestDatabase();
  const { pool } = db;
  await addUser(pool, "pmA", "PROJECT_MANAGER");
  await addUser(pool, "pmB", "PROJECT_MANAGER");
  project = await addProject(pool, "dup-2026", "Duplicate Test", "Client", [{ id: "pmA", canEdit: true }, { id: "pmB", canEdit: true }], { description: "Website." });
  await addMilestone(pool, project, "Staging release", "2027-01-10");
  connA = await addLiveConnection(pool, "pmA");
  connB = await addLiveConnection(pool, "pmB");
});
after(async () => { await db.db.close(); });

describe("dedupe across members", () => {
  test("each mailbox keeps its own rows; same fingerprint; no duplicate suggestions on the shared project", async () => {
    const { pool } = db;
    const { parseGmailMessage } = await import("@/lib/intelligence/email-parse");
    const { storeMessage } = await import("@/lib/intelligence/sync");
    const body = "Hi both,\nWe approved the homepage design, please proceed.\nWe'd also like an AI chatbot on the site.\nIdeally staging by Dec 20.";
    const common = { from: "Pat <pat@client.example>", to: ["pma@gameplan.example", "pmb@gameplan.example"], subject: "Homepage", body, messageId: "CAF-shared-123@mail.client.example", date: "2026-12-03T08:00:00Z" };
    const a = parseGmailMessage(gmailMessage({ id: "aaa111", threadId: "tA", ...common }), ["pmA@gameplan.example"], ["gameplan.example"]);
    const b = parseGmailMessage(gmailMessage({ id: "bbb222", threadId: "tB", labelIds: ["INBOX", "Label_3"], ...common }), ["pmB@gameplan.example"], ["gameplan.example"]);
    assert.equal(a.fingerprint, b.fingerprint);
    const sa = await storeMessage(connA, a), sb = await storeMessage(connB, b);
    assert.notEqual(sa.threadId, sb.threadId);
    assert.equal(await count(pool, `SELECT count(*) FROM email_message WHERE rfc822_message_id='caf-shared-123@mail.client.example'`), 2, "one row per mailbox");
    assert.equal(await count(pool, `SELECT count(DISTINCT fingerprint) FROM email_message WHERE rfc822_message_id='caf-shared-123@mail.client.example'`), 1);
    // re-storing is idempotent
    const again = await storeMessage(connA, a);
    assert.deepEqual([again.inserted, again.threadChanged, again.messageId], [false, false, sa.messageId]);

    await shareThread(pool, sa.threadId, project);
    await shareThread(pool, sb.threadId, project);
    const { analyzeThread } = await import("@/lib/intelligence/analysis");
    const first = await analyzeThread(sa.threadId, project);
    const second = await analyzeThread(sb.threadId, project);
    assert.equal(first.status, "COMPLETED");
    assert.ok((first.created ?? 0) >= 3);
    assert.deepEqual([second.status, second.reason], ["SKIPPED", "no new messages"], "the copy in the second mailbox is the same event: it is not even sent to the AI");
    const dupes = (await pool.query(`SELECT type, count(*)::int n FROM ai_project_suggestion WHERE project_id=$1 GROUP BY type HAVING count(*) > 1`, [project])).rows;
    assert.deepEqual(dupes, []);
    // a decided suggestion is not re-proposed by the other copy either
    await pool.query(`UPDATE ai_project_suggestion SET status='REJECTED' WHERE project_id=$1 AND type='FLAG_SCOPE_CHANGE'`, [project]);
    await pool.query(`UPDATE email_thread SET content_hash='changed' WHERE id=$1`, [sb.threadId]);
    await analyzeThread(sb.threadId, project);
    assert.equal(await count(pool, `SELECT count(*) FROM ai_project_suggestion WHERE project_id=$1 AND type='FLAG_SCOPE_CHANGE'`, [project]), 1);
  });

  test("re-analysing a thread does not resurrect superseded suggestions", async () => {
    const { pool } = db;
    const { addThread } = await import("../helpers/seed");
    const { analyzeThread } = await import("@/lib/intelligence/analysis");
    const { threadId } = await addThread(pool, connA, [
      { from: "pia@client.example", to: ["pma@gameplan.example"], subject: "Staging", body: "We'd like the staging release by Jan 12.", sentAt: "2026-12-02T10:00:00Z" },
      { from: "pia@client.example", to: ["pma@gameplan.example"], subject: "Re: Staging", body: "Sorry, I meant we'd like the staging release by Jan 19.", sentAt: "2026-12-02T11:00:00Z" },
    ]);
    await shareThread(pool, threadId, project);
    const q = `SELECT count(*) FROM ai_project_suggestion WHERE thread_id=$1 AND type='UPDATE_MILESTONE'`;
    const first = await analyzeThread(threadId, project);
    assert.equal(first.status, "COMPLETED");
    const rowsAfterFirst = await count(pool, q, [threadId]);
    assert.ok(rowsAfterFirst >= 1);
    await pool.query(`UPDATE email_thread SET content_hash='changed-again' WHERE id=$1`, [threadId]);
    const again = await analyzeThread(threadId, project);
    assert.deepEqual([again.status, again.reason], ["SKIPPED", "no new messages"], "nothing new was said");
    assert.equal(await count(pool, q, [threadId]), rowsAfterFirst);
  });

  test("each owner still sees only their own copy", async () => {
    const { canViewThread } = await import("@/lib/intelligence/access");
    const rows = (await db.pool.query(`SELECT t.id, c.user_id FROM email_thread t JOIN email_connection c ON c.id=t.connection_id`)).rows;
    for (const r of rows) {
      const other = r.user_id === "pmA" ? "pmB" : "pmA";
      const v = await canViewThread({ id: String(other), name: "", email: "", role: "PROJECT_MANAGER" }, String(r.id));
      assert.equal(v.owner, false);
    }
  });
});

describe("Pub/Sub push webhook", () => {
  const AUD = "https://gameplan.example/api/integrations/gmail/push", SA = "push@gameplan-test.iam.gserviceaccount.example";
  let key: CryptoKey;
  let POST: (req: Request) => Promise<Response>;
  const token = () => new SignJWT({ email: SA, email_verified: true }).setProtectedHeader({ alg: "RS256" }).setIssuer("https://accounts.google.com").setAudience(AUD).setIssuedAt().setExpirationTime("5m").sign(key);
  const push = async (messageId: string, email = "pma@gameplan.example", auth?: string) => POST(new Request("http://localhost/api/integrations/gmail/push", {
    method: "POST", headers: { authorization: auth ?? `Bearer ${await token()}`, "content-type": "application/json" },
    body: JSON.stringify({ message: { messageId, data: Buffer.from(JSON.stringify({ emailAddress: email, historyId: "18446744073709551999" }).replace(/"(\d+)"/, "$1")).toString("base64") } }),
  }));
  before(async () => {
    const pair = await generateKeyPair("RS256");
    key = pair.privateKey;
    (await import("@/lib/intelligence/pubsub")).setPushKeysForTests(async () => pair.publicKey);
    Object.assign(process.env, { GMAIL_PUSH_SYNC_ENABLED: "true", GMAIL_PUBSUB_TOPIC: "projects/test/topics/gmail", GMAIL_PUSH_AUDIENCE: AUD, GMAIL_PUSH_SERVICE_ACCOUNT: SA });
    await db.pool.query(`UPDATE email_connection SET email_address='pma@gameplan.example' WHERE id=$1`, [connA]);
    ({ POST } = await import("@/app/api/integrations/gmail/push/route"));
  });
  after(async () => {
    (await import("@/lib/intelligence/pubsub")).setPushKeysForTests(null);
    for (const k of ["GMAIL_PUSH_SYNC_ENABLED", "GMAIL_PUBSUB_TOPIC", "GMAIL_PUSH_AUDIENCE", "GMAIL_PUSH_SERVICE_ACCOUNT"]) delete process.env[k];
  });
  const jobs = () => count(db.pool, `SELECT count(*) FROM intelligence_job WHERE kind='GMAIL_INCREMENTAL' AND connection_id=$1`, [connA]);

  test("a verified notification is recorded once and only enqueues an incremental sync", async () => {
    assert.equal((await push("pubsub-1")).status, 204);
    const ev = (await db.pool.query(`SELECT email_address, history_id FROM gmail_push_event WHERE pubsub_message_id='pubsub-1'`)).rows[0];
    assert.deepEqual(ev, { email_address: "pma@gameplan.example", history_id: "18446744073709551999" });
    assert.equal(await jobs(), 1);
    assert.equal((await db.pool.query(`SELECT history_id FROM email_sync_state WHERE connection_id=$1`, [connA])).rows[0].history_id, null, "the notification's historyId is never trusted as a cursor");
  });

  test("redelivery of the same Pub/Sub message is a no-op; a burst of new messages coalesces into one queued sync", async () => {
    assert.equal((await push("pubsub-1")).status, 204);
    assert.equal(await count(db.pool, `SELECT count(*) FROM gmail_push_event`), 1);
    assert.equal((await push("pubsub-2")).status, 204);
    assert.equal((await push("pubsub-3")).status, 204);
    assert.equal(await count(db.pool, `SELECT count(*) FROM gmail_push_event`), 3);
    assert.equal(await jobs(), 1, "idempotency key incremental:<connection> while queued");
  });

  test("unverified requests are refused before anything is stored; unknown mailboxes enqueue nothing", async () => {
    const before = await count(db.pool, `SELECT count(*) FROM gmail_push_event`);
    assert.equal((await push("pubsub-x", "pma@gameplan.example", "Bearer a.b.c")).status, 401);
    assert.equal((await push("pubsub-y", "pma@gameplan.example", "")).status, 401);
    assert.equal(await count(db.pool, `SELECT count(*) FROM gmail_push_event`), before);
    assert.equal((await push("pubsub-z", "stranger@elsewhere.example")).status, 204);
    assert.equal(await count(db.pool, `SELECT count(*) FROM intelligence_job WHERE kind='GMAIL_INCREMENTAL'`), 1);
    process.env.GMAIL_PUSH_SYNC_ENABLED = "false";
    assert.equal((await push("pubsub-off")).status, 404);
    process.env.GMAIL_PUSH_SYNC_ENABLED = "true";
  });
});
