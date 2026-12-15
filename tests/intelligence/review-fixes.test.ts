import { strict as assert } from "node:assert";
import { after, before, beforeEach, describe, test } from "node:test";
import type { AppUser } from "@/lib/permissions";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addProject, addThread, addUser, enableAll, shareThread } from "../helpers/seed";
import { addLiveConnection, addSuggestion, count, FakeGoogle } from "../helpers/intel";

/** Regressions found in the GP-W1-075 review of sync, matching, assignment, suggestions and the job queue. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let pm: AppUser, project: string, other: string, conn: string;
const mailbox = () => import("@/lib/intelligence/mailbox");
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const state = async (t: string) => (await db.pool.query(`SELECT match_state, privacy_tier FROM email_thread WHERE id=$1`, [t])).rows[0];
const mail = async (from: string, subject: string, body = "Hello there.", sentAt = daysAgo(1)) => (await addThread(db.pool, conn, [{ from, to: ["pm@gameplan.example"], subject, body, sentAt }])).threadId;

before(async () => {
  enableAll();
  db = await installTestDatabase();
  pm = await addUser(db.pool, "pm", "PROJECT_MANAGER");
  project = await addProject(db.pool, "rev-2026", "Review", "Client", [{ id: "pm", canEdit: true }]);
  other = await addProject(db.pool, "oth-2026", "Other", "Client", [{ id: "pm", canEdit: true }]);
  conn = await addLiveConnection(db.pool, "pm");
});
after(async () => { (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(null); await db.db.close(); });
beforeEach(async () => { for (const t of ["ai_project_suggestion", "email_thread", "project_matching_rule", "intelligence_job"]) await db.pool.query(`DELETE FROM ${t}`); });

describe("inbox", () => {
  test("an undecided thread older than the newest 50 is still listed under Needs a decision", async () => {
    const old = await mail("pat@client.example", "Old question", "Hello", daysAgo(30));
    await db.pool.query(`UPDATE email_thread SET match_state='UNASSIGNED' WHERE id=$1`, [old]);
    for (let i = 0; i < 55; i++) await db.pool.query(`UPDATE email_thread SET match_state='ASSIGNED' WHERE id=$1`, [await mail("pat@client.example", `Filed ${i}`)]);
    const { listInbox } = await mailbox();
    const needs = await listInbox(pm, "NEEDS");
    assert.deepEqual([needs.threads.map((t) => t.id), needs.total], [[old], 1]);
    const p2 = await listInbox(pm, "ASSIGNED", 50, 2);
    assert.deepEqual([p2.threads.length, p2.total], [5, 55]);
  });

  test("a project with many shared threads says how many there are", async () => {
    for (let i = 0; i < 3; i++) await shareThread(db.pool, await mail("pat@client.example", `S${i}`), project);
    const c = await (await mailbox()).projectCommunications(pm, project, 2);
    assert.deepEqual([c.threads.length, c.threadTotal], [2, 3]);
  });
});

describe("assignment and ignoring", () => {
  test("making a shared thread private again removes its quotes and summary from the project", async () => {
    const { assignThread } = await mailbox();
    const t = await mail("pat@client.example", "Salary", "CONFIDENTIAL detail.");
    await assignThread(pm, t, [project, other], true);
    assert.equal((await state(t)).privacy_tier, "PROJECT_SHARED");
    for (const p of [project, other]) await addSuggestion(db.pool, p, { type: "ADD_PROJECT_NOTE", threadId: t, payload: { note: "CONFIDENTIAL" }, evidence: [{ emailRef: "E1", messageId: "1", quote: "CONFIDENTIAL detail." }] });
    await db.pool.query(`INSERT INTO intelligence_analysis(thread_id,project_id,content_hash,prompt_version,provider,model,status,summary) VALUES($1,$2,'h','v','mock','mock','COMPLETED','CONFIDENTIAL')`, [t, project]);
    await assignThread(pm, t, [project], false);
    const left = (await db.pool.query(`SELECT * FROM ai_project_suggestion WHERE project_id=$1`, [project])).rows[0];
    assert.equal(left.status, "DISMISSED");
    assert.ok(!JSON.stringify(left).includes("CONFIDENTIAL"));
    assert.equal(await count(db.pool, `SELECT count(*) FROM intelligence_analysis WHERE project_id=$1`, [project]), 0);
    assert.equal((await state(t)).privacy_tier, "PROJECT_SHARED", "still shared with the other project");
    await assignThread(pm, t, [other], false);
    assert.equal((await state(t)).privacy_tier, "SHARING_AUTHORIZED");
    assert.equal(await count(db.pool, `SELECT count(*) FROM project_matching_rule WHERE kind='THREAD' AND auto_share`), 0);
  });

  test("ignoring a sender also clears their other undecided threads, not filed ones or threads with someone else", async () => {
    const { assignThread, ignoreThread } = await mailbox();
    const [a, b, filed, mixed] = [await mail("news@list.example", "A"), await mail("News@list.example", "B"), await mail("news@list.example", "C"), await mail("news@list.example", "D")];
    await db.pool.query(`UPDATE email_thread SET participants=participants || '{pat@client.example}' WHERE id=$1`, [mixed]);
    await assignThread(pm, filed, [project], false);
    assert.equal((await ignoreThread(pm, a, "sender")).alsoIgnored, 1);
    assert.deepEqual(await Promise.all([a, b, filed, mixed].map(async (t) => (await state(t)).match_state)), ["IGNORED", "IGNORED", "ASSIGNED", "PENDING"]);
  });

  test("a thread filed after being ignored stays filed when new mail arrives", async () => {
    const { assignThread, ignoreThread } = await mailbox();
    const { matchThread } = await import("@/lib/intelligence/matching-store");
    const t = await mail("pat@client.example", "Changed my mind");
    await ignoreThread(pm, t, "sender");
    await ignoreThread(pm, t, "thread");
    await matchThread(t);
    assert.equal((await state(t)).match_state, "IGNORED");
    await assignThread(pm, t, [project], false);
    await matchThread(t);
    assert.equal((await state(t)).match_state, "ASSIGNED");
  });
});

describe("follow-ups", () => {
  test("none for archived projects, or mailboxes that no longer sync", async () => {
    const { scanFollowUps } = await import("@/lib/intelligence/followups");
    await shareThread(db.pool, await mail("pat@client.example", "Q", "Could you send the files?", daysAgo(5)), project);
    for (const [off, on] of [[`UPDATE project SET archived=true WHERE id=${project}`, `UPDATE project SET archived=false WHERE id=${project}`], [`UPDATE email_connection SET status='REVOKED'`, `UPDATE email_connection SET status='ACTIVE'`], [`UPDATE app_user_role SET disabled_at=now()`, `UPDATE app_user_role SET disabled_at=NULL`]]) {
      await db.pool.query(off);
      assert.equal((await scanFollowUps()).created, 0, off);
      await db.pool.query(on);
    }
    assert.equal((await scanFollowUps()).created, 1);
  });
});

describe("suggestions", () => {
  test("one left half-applied by a crash becomes Failed with advice, and is never applied again", async () => {
    const { expireSuggestions } = await import("@/lib/intelligence/suggestions");
    const stuck = await addSuggestion(db.pool, project, { type: "CREATE_TASK", status: "EXECUTING", payload: { title: "X" } });
    const running = await addSuggestion(db.pool, project, { type: "CREATE_TASK", status: "EXECUTING", payload: { title: "Y" } });
    await db.pool.query(`UPDATE ai_project_suggestion SET updated_at=now()-interval '20 minutes' WHERE id=$1`, [stuck]);
    await expireSuggestions();
    const r = async (id: string) => (await db.pool.query(`SELECT status, execution_error FROM ai_project_suggestion WHERE id=$1`, [id])).rows[0];
    assert.equal((await r(stuck)).status, "FAILED");
    assert.match(String((await r(stuck)).execution_error), /Check the project/);
    assert.equal((await r(running)).status, "EXECUTING");
  });

  test("a change that was made is reported as applied even when the notification fails", async () => {
    const { approveSuggestion } = await import("@/lib/intelligence/suggestions");
    const id = await addSuggestion(db.pool, project, { type: "CREATE_TASK", payload: { title: "Applied anyway", description: "" } });
    await db.pool.query(`ALTER TABLE project_notification RENAME TO project_notification_off`);
    const r = await approveSuggestion(pm, id).finally(() => db.pool.query(`ALTER TABLE project_notification_off RENAME TO project_notification`));
    assert.equal(r.status, "APPLIED");
    assert.equal(await count(db.pool, `SELECT count(*) FROM project_task WHERE title='Applied anyway'`), 1);
  });

  test("withdrawing the thread also scrubs the approver's edited copy", async () => {
    const { withdrawThread } = await import("@/lib/intelligence/retention");
    const t = await mail("pat@client.example", "W");
    const id = await addSuggestion(db.pool, project, { type: "ADD_PROJECT_NOTE", threadId: t, status: "APPLIED", payload: { note: "SECRET" } });
    await db.pool.query(`UPDATE ai_project_suggestion SET approved_payload='{"note":"SECRET edited"}' WHERE id=$1`, [id]);
    await db.pool.query(`INSERT INTO ai_project_suggestion_decision(suggestion_id,actor_id,decision,edited_payload) VALUES($1,'pm','EDIT_APPROVE','{"note":"SECRET edited"}')`, [id]);
    await withdrawThread(t, project);
    const all = JSON.stringify((await db.pool.query(`SELECT s.*, d.edited_payload FROM ai_project_suggestion s JOIN ai_project_suggestion_decision d ON d.suggestion_id=s.id WHERE s.id=$1`, [id])).rows);
    assert.ok(!all.includes("SECRET"), all);
  });
});

describe("sync and jobs", () => {
  test("a message deleted in Gmail is marked deleted and leaves the thread view; its stored text waits for retention", async () => {
    const google = new FakeGoogle();
    (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(google.fetch);
    const t = await mail("pat@client.example", "Delete me", "PRIVATE words");
    const id = (await db.pool.query(`SELECT gmail_message_id FROM email_message WHERE thread_id=$1`, [t])).rows[0].gmail_message_id;
    await db.pool.query(`UPDATE email_sync_state SET history_id='500' WHERE connection_id=$1`, [conn]);
    google.history = () => ({ status: 200, body: { historyId: "600", history: [{ id: "600", messagesDeleted: [{ message: { id } }] }] } });
    await (await import("@/lib/intelligence/sync")).runIncremental(conn);
    const m = (await db.pool.query(`SELECT body_text, snippet, deleted_at FROM email_message WHERE thread_id=$1`, [t])).rows[0];
    assert.ok(m.deleted_at);
    assert.notEqual(m.body_text, "", "erasing the stored text is the retention sweep's job");
  });

  test("an import whose job died is shown as failed, a queued one is left alone", async () => {
    const { closeStalledBackfills } = await import("@/lib/intelligence/sync");
    const status = async () => (await db.pool.query(`SELECT backfill_status FROM email_sync_state WHERE connection_id=$1`, [conn])).rows[0].backfill_status;
    await db.pool.query(`UPDATE email_sync_state SET backfill_status='RUNNING', updated_at=now()-interval '10 minutes' WHERE connection_id=$1`, [conn]);
    const id = await (await import("@/lib/intelligence/jobs")).enqueue("GMAIL_BACKFILL", { connectionId: conn });
    await closeStalledBackfills();
    assert.equal(await status(), "RUNNING");
    await db.pool.query(`UPDATE intelligence_job SET status='DEAD' WHERE id=$1`, [id]);
    await closeStalledBackfills();
    assert.equal(await status(), "FAILED");
  });

  test("a job that stops the worker every time ends as dead instead of looping", async () => {
    const { enqueue, claim } = await import("@/lib/intelligence/jobs");
    const id = await enqueue("DIGEST", { maxAttempts: 2 });
    for (let i = 0; i < 2; i++) { assert.equal((await claim("w", 1)).length, 1); await db.pool.query(`UPDATE intelligence_job SET locked_at=now()-interval '16 minutes' WHERE id=$1`, [id]); }
    assert.equal((await claim("w", 1)).length, 0);
    assert.equal((await db.pool.query(`SELECT status FROM intelligence_job WHERE id=$1`, [id])).rows[0].status, "DEAD");
  });

  test("the worker never holds jobs it isn't running", async () => {
    const { enqueue } = await import("@/lib/intelligence/jobs");
    const { runWorker } = await import("@/lib/intelligence/worker");
    for (let i = 0; i < 3; i++) await enqueue("EXPIRE_SUGGESTIONS");
    await runWorker({ maxJobs: 1 });
    assert.equal(await count(db.pool, `SELECT count(*) FROM intelligence_job WHERE status='RUNNING'`), 0);
  });
});

test("client portal: nothing from email reaches the client through approved suggestions", async () => {
  const { approveSuggestion } = await import("@/lib/intelligence/suggestions");
  const { clientProject } = await import("@/lib/client-portal");
  const t = await mail("pat@client.example", "SUBJECT from email");
  await shareThread(db.pool, t, project);
  const client = String((await db.pool.query(`INSERT INTO client_account(email,name,password_hash) VALUES('client@client.example','Cleo','x') RETURNING id`)).rows[0].id);
  await db.pool.query(`INSERT INTO project_client(project_id,client_id) VALUES($1,$2)`, [project, client]);
  const evidence = [{ emailRef: "E1", messageId: "1", quote: "QUOTE from email" }];
  for (const [type, payload] of [["CREATE_TASK", { title: "TITLE from email", description: "DESCRIPTION from email" }], ["ADD_PROJECT_NOTE", { note: "NOTE from email" }], ["ADD_PROJECT_RISK", { note: "RISK from email" }]] as const)
    assert.equal((await approveSuggestion(pm, await addSuggestion(db.pool, project, { type, threadId: t, payload, evidence }))).status, "APPLIED", type);
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_comment WHERE project_id=$1 AND body ~ 'NOTE|RISK' AND NOT client_visible`, [project]), 2);
  const seen = JSON.stringify(await clientProject({ id: client, name: "Cleo", email: "client@client.example" }, project));
  assert.ok(seen.includes("task.created"), "the client still sees that work happened");
  assert.ok(!/from email/i.test(seen), seen);
});
