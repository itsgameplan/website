import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import type { AppUser } from "@/lib/permissions";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addMilestone, addProject, addTaskRow, addThread, addUser, enableAll, shareThread } from "../helpers/seed";
import { addLiveConnection, addSuggestion, asJson, count } from "../helpers/intel";

/**
 * Approval lifecycle: edit & approve keeps the AI original next to the approved version, reject / dismiss,
 * expiry, stale records, concurrent approvals, revert, audit entries and notifications.
 */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let pm: AppUser, pm2: AppUser, fin: AppUser, member: AppUser;
let project: string, threadId: string, milestone: string, task: string, messageId: string;
const s = () => import("@/lib/intelligence/suggestions");
const row = async (id: string) => (await db.pool.query(`SELECT * FROM ai_project_suggestion WHERE id=$1`, [id])).rows[0];
const is409 = (e: unknown) => (e as { status?: number }).status === 409;

before(async () => {
  enableAll();
  db = await installTestDatabase();
  const { pool } = db;
  pm = await addUser(pool, "pm", "PROJECT_MANAGER", "Pat Manager");
  pm2 = await addUser(pool, "pm2", "PROJECT_MANAGER", "Poppy Manager");
  fin = await addUser(pool, "fin", "FINANCE", "Fin Ance");
  member = await addUser(pool, "mem", "MEMBER", "Sam Member");
  project = await addProject(pool, "life-2026", "Lifecycle Project", "Client", [{ id: "pm", canEdit: true, finance: true }, { id: "pm2", canEdit: true }, { id: "fin" }, { id: "mem" }], { description: "Website build." });
  milestone = await addMilestone(pool, project, "Staging release", "2027-01-10");
  task = await addTaskRow(pool, project, "Homepage build", { status: "IN_PROGRESS" });
  const conn = await addLiveConnection(pool, "pm");
  threadId = (await addThread(pool, conn, [{ from: "pat@client.example", to: ["pm@gameplan.example"], subject: "Homepage", body: "We approved the homepage design, please proceed.\nWe'd also like an AI chatbot on the site.\nIdeally staging by Dec 20." }])).threadId;
  messageId = String((await pool.query(`SELECT id FROM email_message WHERE thread_id=$1`, [threadId])).rows[0].id);
  await shareThread(pool, threadId, project);
});
after(async () => { await db.db.close(); });

test("analysis creates PENDING suggestions only and notifies editors about the scope change", async () => {
  const { analyzeThread } = await import("@/lib/intelligence/analysis");
  const out = await analyzeThread(threadId, project);
  assert.equal(out.status, "COMPLETED");
  assert.equal(await count(db.pool, `SELECT count(*) FROM ai_project_suggestion WHERE project_id=$1 AND status<>'PENDING'`, [project]), 0);
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_comment WHERE project_id=$1`, [project]), 0, "analysis never writes project data");
  const notified = (await db.pool.query(`SELECT DISTINCT user_id FROM project_notification WHERE kind='AI_SCOPE_CHANGE' ORDER BY user_id`)).rows.map((r) => r.user_id);
  assert.deepEqual(notified, ["pm", "pm2"], "editors only; never the plain member");
});

test("edit & approve: original and approved payloads stored separately; audit entry with before/after/approver/source", async () => {
  const id = await addSuggestion(db.pool, project, { type: "CREATE_TASK", threadId, title: "Build chatbot", payload: { title: "Build chatbot", description: "From email", dueAt: null, assigneeId: null, milestoneId: null, scopeImpact: "OUT_OF_SCOPE" }, evidence: [{ emailRef: "E1", messageId, quote: "We'd also like an AI chatbot on the site." }] });
  const res = await (await s()).approveSuggestion(pm, id, { edited: { title: "Scope & quote: AI chatbot", dueAt: "2027-01-31" }, note: "quote first" });
  assert.equal(res.status, "APPLIED");
  const r = await row(id);
  assert.equal(asJson<Record<string, unknown>>(r.original_payload).title, "Build chatbot");
  assert.deepEqual([asJson<Record<string, unknown>>(r.approved_payload).title, asJson<Record<string, unknown>>(r.approved_payload).dueAt], ["Scope & quote: AI chatbot", "2027-01-31T17:00:00.000Z"]);
  assert.equal(r.executed_by, "pm");
  const created = asJson<{ createdId: string }>(r.execution_result).createdId;
  const t = (await db.pool.query(`SELECT title, due_at FROM project_task WHERE id=$1`, [created])).rows[0];
  assert.equal(t.title, "Scope & quote: AI chatbot");
  assert.equal((t.due_at as Date).toISOString(), "2027-01-31T17:00:00.000Z");
  const d = (await db.pool.query(`SELECT decision, actor_id, note, edited_payload FROM ai_project_suggestion_decision WHERE suggestion_id=$1`, [id])).rows;
  assert.equal(d.length, 1);
  assert.deepEqual([d[0].decision, d[0].actor_id, d[0].note], ["EDIT_APPROVE", "pm", "quote first"]);
  const activity = asJson<Record<string, unknown>>((await db.pool.query(`SELECT metadata FROM project_activity WHERE action='ai_suggestion.applied' AND metadata->>'suggestionId'=$1`, [id])).rows[0].metadata);
  assert.equal(activity.approverId, "pm");
  assert.equal(activity.sourceThreadId, threadId);
  assert.deepEqual(activity.sourceMessageIds, [messageId]);
  assert.equal(activity.edited, true);
  assert.equal(activity.createdId, created);
  assert.ok("before" in activity && "after" in activity);
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_notification WHERE kind='AI_SUGGESTION_APPLIED' AND user_id='pm'`), 0, "the approver is not notified of their own action");
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_notification WHERE kind='AI_SUGGESTION_APPLIED' AND user_id='pm2'`), 1);
});

test("reject and dismiss: recorded, never applied, cannot be approved afterwards", async () => {
  const lib = await s();
  const a = await addSuggestion(db.pool, project, { type: "ADD_PROJECT_NOTE", threadId, payload: { note: "n" } });
  const b = await addSuggestion(db.pool, project, { type: "ADD_PROJECT_NOTE", threadId, payload: { note: "n" } });
  assert.deepEqual(await lib.rejectSuggestion(pm, a, "REJECT", "wrong", "INACCURATE"), { status: "REJECTED" });
  assert.deepEqual(await lib.rejectSuggestion(member, b, "DISMISS"), { status: "DISMISSED" });
  await assert.rejects(lib.approveSuggestion(pm, a), is409);
  await assert.rejects(lib.rejectSuggestion(pm, a, "DISMISS"), is409);
  const fb = (await db.pool.query(`SELECT decision, feedback, note FROM ai_project_suggestion_decision WHERE suggestion_id=$1`, [a])).rows[0];
  assert.deepEqual(fb, { decision: "REJECT", feedback: "INACCURATE", note: "wrong" });
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_activity WHERE action='ai_suggestion.rejected' AND metadata->>'suggestionId'=$1`, [a]), 1);
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_comment WHERE body LIKE '%#' || $1 || ')%'`, [a]), 0);
});

test("expired suggestions cannot be approved (409) and are marked EXPIRED; the scheduled sweep expires the rest", async () => {
  const lib = await s();
  const old = await addSuggestion(db.pool, project, { type: "ADD_PROJECT_NOTE", threadId, payload: { note: "n" }, expiresAt: new Date(Date.now() - 1000) });
  await assert.rejects(lib.approveSuggestion(pm, old), (e: unknown) => is409(e) && /expired/.test((e as Error).message));
  assert.equal((await row(old)).status, "EXPIRED");
  const old2 = await addSuggestion(db.pool, project, { type: "ADD_PROJECT_NOTE", threadId, payload: { note: "n" }, expiresAt: new Date(Date.now() - 1000) });
  assert.ok((await lib.expireSuggestions()) >= 1);
  assert.equal((await row(old2)).status, "EXPIRED");
  assert.ok(!(await lib.listSuggestions(pm, { view: "pending" })).suggestions.some((x) => x.id === old2));
});

test("a record that changed since the suggestion was made is not overwritten: FAILED with a reason", async () => {
  const lib = await s();
  const id = await addSuggestion(db.pool, project, { type: "UPDATE_MILESTONE", threadId, targetType: "milestone", targetId: milestone, payload: { dueDate: "2026-12-20" }, snapshot: { title: "Staging release", due_date: "2027-01-10" } });
  await db.pool.query(`UPDATE project_milestone SET due_date='2027-02-01' WHERE id=$1`, [milestone]);
  const res = await lib.approveSuggestion(pm, id);
  assert.equal(res.status, "FAILED");
  assert.match(String(res.error), /changed since this suggestion was made \(due_date\)/);
  const ms = (await db.pool.query(`SELECT due_date FROM project_milestone WHERE id=$1`, [milestone])).rows[0];
  assert.equal((ms.due_date as Date).toISOString().slice(0, 10), "2027-02-01");
  assert.equal((await row(id)).status, "FAILED");
  // a deleted target is also stale
  const gone = await addTaskRow(db.pool, project, "Temporary task");
  const sid = await addSuggestion(db.pool, project, { type: "CHANGE_TASK_STATUS", targetType: "task", targetId: gone, payload: { status: "DONE" }, snapshot: { status: "TODO" } });
  await db.pool.query(`DELETE FROM project_task WHERE id=$1`, [gone]);
  assert.match(String((await lib.approveSuggestion(pm, sid)).error), /record deleted/);
});

test("concurrent double approval applies exactly once", async () => {
  const lib = await s();
  const id = await addSuggestion(db.pool, project, { type: "CREATE_TASK", threadId, payload: { title: "Exactly once task", description: "", dueAt: null, assigneeId: null, milestoneId: null } });
  const results = await Promise.allSettled([lib.approveSuggestion(pm, id), lib.approveSuggestion(pm2, id), lib.approveSuggestion(pm, id)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  for (const r of results.filter((r) => r.status === "rejected")) assert.ok(is409((r as PromiseRejectedResult).reason));
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_task WHERE title='Exactly once task'`), 1);
  assert.equal(await count(db.pool, `SELECT count(*) FROM ai_project_suggestion_decision WHERE suggestion_id=$1`, [id]), 1);
});

test("revert where supported: milestone date restored, created task removed; notes and changed records refuse", async () => {
  const lib = await s();
  await db.pool.query(`UPDATE project_milestone SET due_date='2027-01-10' WHERE id=$1`, [milestone]);
  const id = await addSuggestion(db.pool, project, { type: "UPDATE_MILESTONE", threadId, targetType: "milestone", targetId: milestone, payload: { dueDate: "2026-12-20" }, snapshot: { title: "Staging release", due_date: "2027-01-10" } });
  assert.equal((await lib.approveSuggestion(pm, id)).status, "APPLIED");
  const due = async () => ((await db.pool.query(`SELECT due_date FROM project_milestone WHERE id=$1`, [milestone])).rows[0].due_date as Date).toISOString().slice(0, 10);
  assert.equal(await due(), "2026-12-20");
  assert.deepEqual(await lib.revertSuggestion(pm, id), { reverted: true });
  assert.equal(await due(), "2027-01-10");
  await assert.rejects(lib.revertSuggestion(pm, id), is409, "only once");
  assert.equal(await count(db.pool, `SELECT count(*) FROM ai_project_suggestion_decision WHERE suggestion_id=$1 AND decision='REVERT'`, [id]), 1);
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_activity WHERE action='ai_suggestion.reverted' AND metadata->>'suggestionId'=$1`, [id]), 1);

  const create = await addSuggestion(db.pool, project, { type: "CREATE_TASK", payload: { title: "Revert me", description: "", dueAt: null, assigneeId: null, milestoneId: null } });
  await lib.approveSuggestion(pm, create);
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_task WHERE title='Revert me'`), 1);
  await lib.revertSuggestion(pm, create);
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_task WHERE title='Revert me'`), 0);

  const note = await addSuggestion(db.pool, project, { type: "ADD_PROJECT_NOTE", payload: { note: "kept" } });
  await lib.approveSuggestion(pm, note);
  await assert.rejects(lib.revertSuggestion(pm, note), (e: unknown) => is409(e) && /cannot be reverted/.test((e as Error).message));

  const status = await addSuggestion(db.pool, project, { type: "CHANGE_TASK_STATUS", targetType: "task", targetId: task, payload: { status: "DONE" }, snapshot: { status: "IN_PROGRESS" } });
  await lib.approveSuggestion(pm, status);
  await db.pool.query(`UPDATE project_task SET status='BLOCKED' WHERE id=$1`, [task]);
  await assert.rejects(lib.revertSuggestion(pm, status), (e: unknown) => is409(e) && /changed after/.test((e as Error).message));
  assert.equal((await db.pool.query(`SELECT status FROM project_task WHERE id=$1`, [task])).rows[0].status, "BLOCKED");
  await assert.rejects(lib.revertSuggestion(member, status), (e: unknown) => (e as { status?: number }).status === 403);
});

test("financial suggestions from analysis reach finance people only, and are display-only", async () => {
  const { pool } = db;
  const conn = String((await pool.query(`SELECT id FROM email_connection WHERE user_id='pm'`)).rows[0].id);
  const t = (await addThread(pool, conn, [{ from: "pat@client.example", to: ["pm@gameplan.example"], subject: "Invoice 88", body: "We have paid invoice 88 in full yesterday." }])).threadId;
  await shareThread(pool, t, project);
  await pool.query(`DELETE FROM project_notification`);
  const { analyzeThread } = await import("@/lib/intelligence/analysis");
  await analyzeThread(t, project);
  const fs = (await pool.query(`SELECT type, supported, restricted_financial, title FROM ai_project_suggestion WHERE thread_id=$1`, [t])).rows;
  assert.deepEqual(fs.map((r) => [r.type, r.supported, r.restricted_financial]), [["FLAG_FINANCIAL_EVENT", false, true]]);
  assert.match(String(fs[0].title), /claim|verify/i);
  const recipients = (await pool.query(`SELECT DISTINCT user_id FROM project_notification ORDER BY user_id`)).rows.map((r) => r.user_id);
  assert.ok(!recipients.includes("mem") && !recipients.includes("pm2"), `non-finance users notified: ${recipients}`);
  const lib = await s();
  assert.equal((await lib.listSuggestions(member, { projectId: project, type: "FLAG_FINANCIAL_EVENT" })).suggestions.length, 0);
  assert.equal(await count(pool, `SELECT count(*) FROM project_payment`), 0);
});
