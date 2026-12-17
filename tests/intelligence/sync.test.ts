import { strict as assert } from "node:assert";
import { after, before, beforeEach, describe, test } from "node:test";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addUser, enableAll } from "../helpers/seed";
import { addLiveConnection, count, FakeGoogle, gmailMessage, type BuildMessage } from "../helpers/intel";

/**
 * Sync engine against a fake Gmail: historical backfill paging, cancellation, partial-failure resume, 429 retry,
 * local eligibility re-check, incremental history (added / deleted / label changes), duplicate and out-of-order
 * notifications, expired cursor. History ids are deliberately larger than 2^64.
 */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let google: FakeGoogle;
const BIG = "98765432109876543210"; // > 2^64
const BIGGER = "98765432109876543299";
let n = 0;
const uid = () => `m${(++n).toString(16).padStart(8, "0")}`;
const client = (over: Partial<BuildMessage> = {}) => gmailMessage({ id: uid(), from: "Pat <pat@client.example>", to: ["pm1@gameplan.example"], subject: "Website update", body: "Hello, the homepage copy is attached.", date: "2026-12-02T09:00:00Z", ...over });

async function sync() { return import("@/lib/intelligence/sync"); }
const state = async (conn: string) => (await db.pool.query(`SELECT * FROM email_sync_state WHERE connection_id=$1`, [conn])).rows[0];

before(async () => {
  enableAll();
  db = await installTestDatabase();
  for (const u of ["pm1", "pm2", "pm3", "pm4", "pm5", "pm6", "pm7", "pm8"]) await addUser(db.pool, u, "PROJECT_MANAGER");
});
after(async () => { (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(null); await db.db.close(); });
beforeEach(async () => {
  google = new FakeGoogle();
  google.profile.historyId = BIG;
  (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(google.fetch);
});

describe("historical backfill", () => {
  test("pages through results, re-checks rules locally, never stores ineligible mail, cursor taken first", async () => {
    const { pool } = db;
    const conn = await addLiveConnection(pool, "pm1", { approvedDomains: ["client.example"], historyStartDate: "2026-11-01" });
    const eligible = Array.from({ length: 60 }, (_, i) => client({ threadId: `thr-${i % 20}`, subject: `Website update ${i % 20}` }));
    const ineligible = [
      client({ from: "stranger@other.example", body: "PRIVATE personal note" }),
      client({ from: "newsletter@client.example", body: "PRIVATE newsletter" }),
      client({ labelIds: ["SPAM"], body: "PRIVATE spam" }),
      client({ date: "2026-10-01T09:00:00Z", body: "PRIVATE too old" }),
      client({ labelIds: ["CATEGORY_PROMOTIONS"], body: "PRIVATE promo" }),
    ];
    google.add(...eligible.slice(0, 30), ...ineligible, ...eligible.slice(30));
    const { startBackfill, runBackfillPage } = await sync();
    assert.ok(await startBackfill(conn), "job enqueued");
    assert.equal(await count(pool, `SELECT count(*) FROM intelligence_job WHERE kind='GMAIL_BACKFILL' AND connection_id=$1`, [conn]), 1);

    const first = await runBackfillPage(conn);
    assert.deepEqual(first, { done: false, scanned: 50, imported: 45 });
    let s = await state(conn);
    assert.equal(s.backfill_status, "RUNNING");
    assert.equal(s.backfill_page_token, "50");
    assert.equal(s.history_id, BIG, "cursor stored as an exact string");
    assert.equal(await count(pool, `SELECT count(*) FROM intelligence_job WHERE kind='GMAIL_BACKFILL' AND connection_id=$1`, [conn]), 2, "next page queued");
    const list = google.calls.find((c) => c.url.pathname.endsWith("/messages"))!;
    assert.match(list.url.searchParams.get("q")!, /after:2026\/11\/01 .*from:@client\.example/);
    assert.equal(list.url.searchParams.get("includeSpamTrash"), "false");
    assert.ok(google.calls.findIndex((c) => c.url.pathname.endsWith("/profile")) < google.calls.indexOf(list), "profile (cursor) read before listing");

    const second = await runBackfillPage(conn);
    assert.deepEqual(second, { done: true, scanned: 65, imported: 15 });
    s = await state(conn);
    assert.deepEqual([s.backfill_status, s.backfill_page_token, s.backfill_scanned, s.backfill_imported], ["COMPLETED", null, 65, 60]);
    assert.ok(s.backfill_finished_at);
    assert.equal(await count(pool, `SELECT count(*) FROM email_message WHERE connection_id=$1`, [conn]), 60);
    assert.equal(await count(pool, `SELECT count(*) FROM email_thread WHERE connection_id=$1`, [conn]), 20);
    assert.equal(await count(pool, `SELECT count(*) FROM email_message WHERE body_text LIKE '%PRIVATE%' OR snippet LIKE '%PRIVATE%' OR from_address <> 'pat@client.example'`), 0, "ineligible mail never stored, not even as EXCLUDED");
    assert.equal(await count(pool, `SELECT count(DISTINCT payload->>'threadId') FROM intelligence_job WHERE kind='MATCH_THREAD' AND connection_id=$1`, [conn]), 20, "each stored thread queued for matching");
    assert.equal(await count(pool, `SELECT count(*) FROM intelligence_job WHERE kind='ANALYZE_THREAD'`), 0, "nothing goes to the AI from sync");
    const t = (await pool.query(`SELECT participants, message_count, content_hash FROM email_thread WHERE connection_id=$1 AND gmail_thread_id='thr-0'`, [conn])).rows[0];
    assert.equal(t.message_count, 3);
    assert.deepEqual(t.participants, ["pat@client.example", "pm1@gameplan.example"]);
    assert.match(String(t.content_hash), /^[0-9a-f]{64}$/);
  });

  test("default preferences: the backfill completes without listing anything", async () => {
    const conn = await addLiveConnection(db.pool, "pm2", { approvedDomains: [] });
    google.add(client());
    const { runBackfillPage, startBackfill } = await sync();
    await startBackfill(conn);
    assert.deepEqual(await runBackfillPage(conn), { done: true, reason: "no sync rules yet" });
    assert.equal(google.calls.length, 0);
    assert.equal((await state(conn)).backfill_status, "COMPLETED");
  });

  test("GP-QA-004: cancelling while a page is being read is not lost", async () => {
    const conn = await addLiveConnection(db.pool, "pm8");
    google.add(...Array.from({ length: 55 }, () => client()));
    const { startBackfill, runBackfillPage, cancelBackfill } = await sync(), real = db.pool.query;
    await startBackfill(conn);
    // the person presses Cancel just before the page is written down
    db.pool.query = (async (text: string, params?: unknown[]) => { if (text.includes("backfill_imported=backfill_imported+$4")) { db.pool.query = real; await cancelBackfill(conn); } return real(text, params); }) as typeof real;
    try { await runBackfillPage(conn); } finally { db.pool.query = real; }
    assert.equal((await state(conn)).backfill_status, "CANCEL_REQUESTED");
    assert.deepEqual(await runBackfillPage(conn), { done: true, reason: "cancelled" });
  });

  test("cancel stops before the next page", async () => {
    const conn = await addLiveConnection(db.pool, "pm3");
    google.add(...Array.from({ length: 55 }, () => client()));
    const { startBackfill, runBackfillPage, cancelBackfill } = await sync();
    await startBackfill(conn);
    await runBackfillPage(conn);
    const before = google.calls.length;
    await cancelBackfill(conn);
    assert.equal((await state(conn)).backfill_status, "CANCEL_REQUESTED");
    assert.deepEqual(await runBackfillPage(conn), { done: true, reason: "cancelled" });
    const s = await state(conn);
    assert.deepEqual([s.backfill_status, s.backfill_page_token], ["CANCELLED", null]);
    assert.equal(google.calls.length, before, "no Gmail calls after cancellation");
    assert.equal(await count(db.pool, `SELECT count(*) FROM email_message WHERE connection_id=$1`, [conn]), 50);
    await cancelBackfill(conn); // no-op when not running
    assert.equal((await state(conn)).backfill_status, "CANCELLED");
  });

  test("a failure mid-page keeps the page token; the retry resumes the same page without duplicates", async () => {
    const conn = await addLiveConnection(db.pool, "pm4");
    const msgs = Array.from({ length: 12 }, () => client());
    google.add(...msgs);
    google.fail(new RegExp(`/messages/${msgs[7].id}`), 400);
    const { startBackfill, runBackfillPage } = await sync();
    await startBackfill(conn);
    await assert.rejects(runBackfillPage(conn), (e: { code?: string }) => e.code === "bad_request");
    assert.equal(await count(db.pool, `SELECT count(*) FROM email_message WHERE connection_id=$1`, [conn]), 7);
    let s = await state(conn);
    assert.deepEqual([s.backfill_status, s.backfill_page_token, s.backfill_scanned], ["RUNNING", null, 0], "progress not advanced past the failed page");
    assert.deepEqual(await runBackfillPage(conn), { done: true, scanned: 12, imported: 12 });
    assert.equal(await count(db.pool, `SELECT count(*) FROM email_message WHERE connection_id=$1`, [conn]), 12);
    s = await state(conn);
    assert.equal(s.backfill_status, "COMPLETED");
  });

  test("429 rate limit is retried with backoff; a message deleted meanwhile (404) is skipped", async () => {
    const conn = await addLiveConnection(db.pool, "pm5");
    const [a, b, c] = [client(), client(), client()];
    google.add(a, b, c);
    google.messages.delete(b.id); // listed but gone by the time we fetch it
    google.fail(new RegExp(`/messages/${a.id}`), 429);
    const { startBackfill, runBackfillPage } = await sync();
    await startBackfill(conn);
    assert.deepEqual(await runBackfillPage(conn), { done: true, scanned: 3, imported: 2 });
    assert.equal(google.count(new RegExp(`/messages/${a.id}`)), 2, "one 429 then success");
  });
});

describe("incremental sync (History API)", () => {
  let conn: string;
  const gi = new FakeGoogle();
  const starts: string[] = [];
  let kept: ReturnType<typeof client>, toDelete: ReturnType<typeof client>, toSpam: ReturnType<typeof client>;
  before(async () => {
    conn = await addLiveConnection(db.pool, "pm6");
    // own fake (the file-level beforeEach replaces `google` before every test)
    gi.profile.historyId = BIG;
    (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(gi.fetch);
    kept = client(); toDelete = client(); toSpam = client();
    gi.add(kept, toDelete, toSpam);
    const { startBackfill, runBackfillPage } = await sync();
    await startBackfill(conn);
    await runBackfillPage(conn);
    assert.equal((await state(conn)).history_id, BIG);
  });
  beforeEach(async () => { (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(gi.fetch); });

  test("added, deleted and relabelled messages are applied; cursor advances to the newest id (as a string)", async () => {
    const added = client({ threadId: kept.threadId, body: "A new reply about the homepage." });
    const ineligibleAdded = client({ from: "friend@personal.example", body: "PRIVATE dinner plans" });
    gi.messages.set(added.id, added);
    gi.messages.set(ineligibleAdded.id, ineligibleAdded);
    gi.messages.set(toSpam.id, { ...toSpam, labelIds: ["SPAM"] });
    gi.history = (start, page) => {
      starts.push(start);
      if (!page) return { status: 200, body: { history: [
        { id: "1", messagesAdded: [{ message: { id: added.id, threadId: added.threadId } }, { message: { id: ineligibleAdded.id, threadId: ineligibleAdded.threadId } }] },
        { id: "2", messagesDeleted: [{ message: { id: toDelete.id, threadId: toDelete.threadId } }] },
      ], nextPageToken: "p2", historyId: "98765432109876543250" } };
      return { status: 200, body: { history: [{ id: "3", labelsAdded: [{ message: { id: toSpam.id, threadId: toSpam.threadId, labelIds: ["SPAM"] } }] }], historyId: BIGGER } };
    };
    const { runIncremental } = await sync();
    const res = await runIncremental(conn);
    assert.equal(res.done, true);
    assert.deepEqual(starts, [BIG, BIG], "every page is read from the stored cursor");
    assert.equal((await state(conn)).history_id, BIGGER);
    const rows = (await db.pool.query(`SELECT gmail_message_id, deleted_at IS NOT NULL AS deleted, relevance FROM email_message WHERE connection_id=$1 ORDER BY id`, [conn])).rows;
    const by = Object.fromEntries(rows.map((r) => [r.gmail_message_id, r]));
    assert.equal(by[added.id].relevance, "ELIGIBLE");
    assert.equal(by[toDelete.id].deleted, true);
    assert.equal(by[toSpam.id].relevance, "EXCLUDED", "a message that became ineligible is hidden");
    assert.equal(by[ineligibleAdded.id], undefined, "ineligible new mail never stored");
    const thread = (await db.pool.query(`SELECT message_count FROM email_thread WHERE connection_id=$1 AND gmail_thread_id=$2`, [conn, kept.threadId])).rows[0];
    assert.equal(thread.message_count, 2);
  });

  test("a message that became ineligible no longer counts in its thread", async () => {
    const t = (await db.pool.query(`SELECT message_count FROM email_thread WHERE connection_id=$1 AND gmail_thread_id=$2`, [conn, toSpam.threadId])).rows[0];
    const stored = (await db.pool.query(`SELECT relevance FROM email_message WHERE connection_id=$1 AND gmail_message_id=$2`, [conn, toSpam.id])).rows[0];
    assert.equal(stored.relevance, "EXCLUDED");
    assert.equal(t.message_count, 0, "excluded message still counted on the thread");
  });

  test("duplicate notification (same history again) changes nothing", async () => {
    const before = await count(db.pool, `SELECT count(*) FROM email_message WHERE connection_id=$1`, [conn]);
    const jobs = await count(db.pool, `SELECT count(*) FROM intelligence_job WHERE connection_id=$1`, [conn]);
    const { runIncremental } = await sync();
    await runIncremental(conn);
    assert.equal(await count(db.pool, `SELECT count(*) FROM email_message WHERE connection_id=$1`, [conn]), before);
    assert.equal(await count(db.pool, `SELECT count(*) FROM intelligence_job WHERE connection_id=$1`, [conn]), jobs, "unchanged threads are not re-queued");
    assert.equal((await state(conn)).history_id, BIGGER);
  });

  test("out-of-order (older) history id never moves the cursor back", async () => {
    gi.history = () => ({ status: 200, body: { history: [], historyId: BIG } });
    const { runIncremental } = await sync();
    await runIncremental(conn);
    assert.equal((await state(conn)).history_id, BIGGER);
    gi.history = () => ({ status: 200, body: { history: [], historyId: "99" } });
    await runIncremental(conn);
    assert.equal((await state(conn)).history_id, BIGGER, "numeric, not lexicographic");
  });

  test("expired cursor (404) → fresh cursor from the profile and a bounded backfill, not an error", async () => {
    gi.history = () => ({ status: 404, body: { error: "Requested entity was not found." } });
    gi.profile.historyId = "98765432109876549999";
    const { runIncremental } = await sync();
    assert.deepEqual(await runIncremental(conn), { done: true, reason: "cursor expired, controlled resync started" });
    const s = await state(conn);
    assert.equal(s.history_id, "98765432109876549999");
    assert.equal(s.backfill_status, "RUNNING");
    assert.equal(await count(db.pool, `SELECT count(*) FROM intelligence_job WHERE kind='GMAIL_BACKFILL' AND connection_id=$1 AND status='QUEUED'`, [conn]), 1);
  });

  test("no cursor yet → starts a backfill; disconnected connection → nothing", async () => {
    const other = await addLiveConnection(db.pool, "pm7");
    const { runIncremental } = await sync();
    assert.deepEqual(await runIncremental(other), { done: true, reason: "no cursor, backfill started" });
    await db.pool.query(`UPDATE email_connection SET status='DISCONNECTED' WHERE id=$1`, [other]);
    const calls = gi.calls.length;
    assert.deepEqual(await runIncremental(other), { done: true, reason: "not connected" });
    assert.equal(gi.calls.length, calls);
  });
});
