import { strict as assert } from "node:assert";
import { after, before, beforeEach, test } from "node:test";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addProject, addThread, addUser, enableAll, shareThread } from "../helpers/seed";
import { addLiveConnection, count, FakeGoogle } from "../helpers/intel";

/** Postgres job queue: idempotent enqueue, claim, retry with backoff, dead-letter, stale locks, budget deferral. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
const jobs = () => import("@/lib/intelligence/jobs");
const job = async (id: string) => (await db.pool.query(`SELECT * FROM intelligence_job WHERE id=$1`, [id])).rows[0];

before(async () => { enableAll(); db = await installTestDatabase(); await addUser(db.pool, "pm1", "PROJECT_MANAGER"); });
after(async () => { (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(null); await db.db.close(); });
beforeEach(async () => { await db.pool.query(`DELETE FROM intelligence_job`); });

test("enqueue is idempotent while a job with the same key is queued or running, and allowed again afterwards", async () => {
  const { enqueue, claim, succeed } = await jobs();
  const a = await enqueue("DIGEST", { idempotencyKey: "k1", payload: { kind: "DAILY" } });
  assert.ok(a);
  assert.equal(await enqueue("DIGEST", { idempotencyKey: "k1" }), null);
  const [claimed] = await claim("w1", 5);
  assert.equal(claimed.id, a);
  assert.deepEqual(claimed.payload, { kind: "DAILY" });
  assert.equal(await enqueue("DIGEST", { idempotencyKey: "k1" }), null, "still running");
  await succeed(a!);
  assert.ok(await enqueue("DIGEST", { idempotencyKey: "k1" }), "finished jobs do not block a new run");
  assert.ok(await enqueue("DIGEST"), "no key → always enqueued");
  assert.ok(await enqueue("DIGEST"));
});

test("claim: only ready jobs, in order, each by one worker; attempts counted; stale locks recovered", async () => {
  const { enqueue, claim } = await jobs();
  const first = await enqueue("DIGEST", { runAfter: new Date(Date.now() - 60_000) });
  const second = await enqueue("DIGEST");
  const later = await enqueue("DIGEST", { runAfter: new Date(Date.now() + 3_600_000) });
  const w1 = await claim("w1", 1);
  assert.deepEqual(w1.map((j) => j.id), [first]);
  const w2 = await claim("w2", 5);
  assert.deepEqual(w2.map((j) => j.id), [second], "a claimed job is not handed out twice; future jobs wait");
  assert.deepEqual(await claim("w3", 5), []);
  const j = await job(first!);
  assert.deepEqual([j.status, j.attempts, j.locked_by], ["RUNNING", 1, "w1"]);
  assert.equal((await job(later!)).status, "QUEUED");
  // a worker that died mid-job: its lock is released after 15 minutes
  await db.pool.query(`UPDATE intelligence_job SET locked_at=now() - interval '16 minutes' WHERE id=$1`, [first]);
  const again = await claim("w4", 5);
  assert.deepEqual(again.map((x) => [x.id, x.attempts]), [[first, 2]]);
});

test("fail: exponential backoff, dead-letter after max attempts, non-retryable straight to DEAD, secrets redacted", async () => {
  const { enqueue, claim, fail, safeError } = await jobs();
  const id = (await enqueue("DIGEST", { maxAttempts: 3 }))!;
  const err = new Error("Gmail said no for Bearer ya29.SECRET-token and 1//refresh-SECRET with sk-ant-api03-SECRET");
  const t0 = Date.now();
  let [j] = await claim("w", 1);
  assert.equal(await fail(j, err), false);
  let row = await job(id);
  assert.equal(row.status, "QUEUED");
  const delay1 = (row.run_after as Date).getTime() - t0;
  assert.ok(delay1 >= 29_000 && delay1 <= 32_000, `first retry after ~30s (${delay1})`);
  assert.ok(!String(row.last_error).includes("SECRET"), String(row.last_error));
  assert.match(String(row.last_error), /\[redacted\]/);

  await db.pool.query(`UPDATE intelligence_job SET run_after=now() WHERE id=$1`, [id]);
  [j] = await claim("w", 1);
  await fail(j, err);
  row = await job(id);
  const delay2 = (row.run_after as Date).getTime() - Date.now();
  assert.ok(delay2 >= 58_000 && delay2 <= 61_000, `second retry after ~60s (${delay2})`);

  await db.pool.query(`UPDATE intelligence_job SET run_after=now() WHERE id=$1`, [id]);
  [j] = await claim("w", 1);
  assert.equal(j.attempts, 3);
  assert.equal(await fail(j, err), true);
  row = await job(id);
  assert.equal(row.status, "DEAD");
  assert.ok(row.finished_at);
  assert.deepEqual(await claim("w", 5), [], "dead jobs are never claimed");

  const other = (await enqueue("DIGEST"))!;
  [j] = await claim("w", 1);
  assert.equal(await fail(j, new Error("bad request"), false), true);
  assert.equal((await job(other)).status, "DEAD");
  assert.equal(safeError("plain"), "Error: plain");
  assert.ok(safeError(new Error("x".repeat(1000))).length <= 300);
});

test("cancelJobs only touches queued jobs of that connection (optionally by kind)", async () => {
  const { enqueue, cancelJobs, claim } = await jobs();
  const conn = await addLiveConnection(db.pool, "pm1");
  const a = await enqueue("GMAIL_BACKFILL", { connectionId: conn });
  const b = await enqueue("MATCH_THREAD", { connectionId: conn });
  const other = await enqueue("DIGEST");
  await cancelJobs(conn, ["GMAIL_BACKFILL"]);
  assert.equal((await job(a!)).status, "CANCELLED");
  assert.equal((await job(b!)).status, "QUEUED");
  await claim("w", 5);
  await cancelJobs(conn);
  assert.equal((await job(b!)).status, "RUNNING", "running jobs are not cancelled from under the worker");
  assert.equal((await job(other!)).status, "RUNNING");
});

test("runJob: budget exhaustion defers analysis without burning an attempt", async () => {
  const { pool } = db;
  const { enqueue, claim } = await jobs();
  const { runJob } = await import("@/lib/intelligence/worker");
  const project = await addProject(pool, "budget-2026", "Budget Test", "Client", [{ id: "pm1", canEdit: true }]);
  const conn = String((await pool.query(`SELECT id FROM email_connection WHERE user_id='pm1'`)).rows[0].id);
  const { threadId } = await addThread(pool, conn, [{ from: "pat@client.example", subject: "Budget", body: "We approved the design, please proceed." }]);
  await shareThread(pool, threadId, project);
  await pool.query(`INSERT INTO ai_usage_record(provider,model,purpose,cost_usd_micros) VALUES('anthropic','claude-test','analysis:fast',$1)`, [5_000_000]);
  const id = (await enqueue("ANALYZE_THREAD", { connectionId: conn, payload: { threadId, projectId: project } }))!;
  const [j] = await claim("w", 1);
  const t0 = Date.now();
  assert.equal(await runJob(j), "deferred");
  const row = await job(id);
  assert.deepEqual([row.status, row.attempts], ["QUEUED", 0]);
  assert.ok((row.run_after as Date).getTime() - t0 >= 6 * 3_600_000 - 5_000, "deferred by ~6h for the daily budget");
  assert.match(String(row.last_error), /budget/);
  assert.equal(await count(pool, `SELECT count(*) FROM intelligence_analysis`), 0, "no model call was made");
  assert.equal(await count(pool, `SELECT count(*) FROM ai_project_suggestion`), 0);
  await pool.query(`DELETE FROM ai_usage_record`);
});

test("runJob: Gmail failures retry, count consecutive failures and notify the owner once at the third", async () => {
  const { pool } = db;
  const google = new FakeGoogle();
  google.token = () => ({ status: 503, body: {} }); // Google is down
  (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(google.fetch);
  await addUser(pool, "pm2", "PROJECT_MANAGER");
  const conn = await addLiveConnection(pool, "pm2", {}, { expiresInMs: -1000 });
  await pool.query(`UPDATE email_sync_state SET history_id='500' WHERE connection_id=$1`, [conn]);
  const { enqueue, claim } = await jobs();
  const { runJob } = await import("@/lib/intelligence/worker");
  const id = (await enqueue("GMAIL_INCREMENTAL", { connectionId: conn, maxAttempts: 10 }))!;
  for (let i = 1; i <= 4; i++) {
    await pool.query(`UPDATE intelligence_job SET run_after=now() WHERE id=$1`, [id]);
    const [j] = await claim("w", 1);
    assert.equal(await runJob(j), "retry");
  }
  const s = (await pool.query(`SELECT consecutive_failures, last_error FROM email_sync_state WHERE connection_id=$1`, [conn])).rows[0];
  assert.equal(s.consecutive_failures, 4);
  assert.equal(await count(pool, `SELECT count(*) FROM project_notification WHERE user_id='pm2' AND kind='GMAIL_SYNC_FAILED'`), 1);
  // a revoked grant is not retried
  google.token = () => ({ status: 400, body: { error: "invalid_grant" } });
  await pool.query(`UPDATE intelligence_job SET run_after=now() WHERE id=$1`, [id]);
  const [j] = await claim("w", 1);
  assert.equal(await runJob(j), "dead");
  assert.equal((await pool.query(`SELECT status FROM email_connection WHERE id=$1`, [conn])).rows[0].status, "NEEDS_RECONNECT");
});

test("scheduleRecurring enqueues each time bucket once", async () => {
  const { scheduleRecurring } = await import("@/lib/intelligence/worker");
  const monday6 = new Date("2026-12-07T06:05:00Z");
  await scheduleRecurring(monday6);
  await scheduleRecurring(monday6);
  await scheduleRecurring(new Date("2026-12-07T06:10:00Z"));
  const kinds = (await db.pool.query(`SELECT kind, count(*)::int n FROM intelligence_job GROUP BY kind ORDER BY kind`)).rows;
  assert.deepEqual(Object.fromEntries(kinds.map((r) => [r.kind, r.n])), { COMMUNICATION_SWEEP: 1, DIGEST: 3, EXPIRE_SUGGESTIONS: 1, FOLLOW_UP_SCAN: 1, GMAIL_RECONCILE_ALL: 1, RETENTION_SWEEP: 1 });
});
