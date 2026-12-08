import { strict as assert } from "node:assert";
import { after, before, describe, test } from "node:test";
import type { AppUser } from "@/lib/permissions";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addMilestone, addProject, addTaskRow, addThread, addUser, enableAll, shareThread } from "../helpers/seed";
import { addLiveConnection, addSuggestion, count } from "../helpers/intel";

/**
 * Access control for mail and AI suggestions: IDOR (other people's threads / suggestions / attachments → 404),
 * admins never read unshared mail, finance-restricted items, approval rights, and immediate loss of access.
 */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
const U: Record<string, AppUser> = {};
let project: string, other: string, privateThread: string, sharedThread: string, otherThread: string, attachmentId: string;
let taskMine: string, taskTheirs: string, milestone: string;
const S: Record<string, string> = {};

const access = () => import("@/lib/intelligence/access");
const mailbox = () => import("@/lib/intelligence/mailbox");
const suggestions = () => import("@/lib/intelligence/suggestions");
const is404 = (e: unknown) => (e as { status?: number }).status === 404;
const is403 = (e: unknown) => (e as { status?: number }).status === 403;

before(async () => {
  enableAll();
  db = await installTestDatabase();
  const { pool } = db;
  for (const [id, role] of [["owner", "OWNER"], ["admin", "ADMIN"], ["pm", "PROJECT_MANAGER"], ["pmNoFin", "PROJECT_MANAGER"], ["member", "MEMBER"], ["assignee", "MEMBER"], ["fin", "FINANCE"], ["outsider", "MEMBER"], ["leaver", "MEMBER"]] as const) U[id] = await addUser(pool, id, role);
  project = await addProject(pool, "acl-2026", "ACL Project", "Client", [{ id: "pm", canEdit: true, finance: true }, { id: "pmNoFin", canEdit: true }, { id: "member" }, { id: "assignee" }, { id: "fin" }, { id: "leaver" }]);
  other = await addProject(pool, "acl-other-2026", "Other Project", "Other", [{ id: "outsider", canEdit: true }]);
  taskMine = await addTaskRow(pool, project, "Write homepage copy", { assignee: "assignee", status: "TODO" });
  taskTheirs = await addTaskRow(pool, project, "Design logo", { assignee: "member", status: "TODO" });
  milestone = await addMilestone(pool, project, "Launch", "2027-01-10");
  const conn = await addLiveConnection(pool, "pm");
  const outsiderConn = await addLiveConnection(pool, "outsider");
  privateThread = (await addThread(pool, conn, [{ from: "pat@client.example", subject: "Private", body: "PRIVATE personal matter" }])).threadId;
  sharedThread = (await addThread(pool, conn, [{ from: "pat@client.example", subject: "Shared", body: "Project matter" }])).threadId;
  otherThread = (await addThread(pool, outsiderConn, [{ from: "lee@other.example", subject: "Other", body: "Other mailbox" }])).threadId;
  await shareThread(pool, sharedThread, project);
  const msg = (await pool.query(`SELECT id FROM email_message WHERE thread_id=$1`, [privateThread])).rows[0].id;
  attachmentId = String((await pool.query(`INSERT INTO email_attachment(message_id,part_id,gmail_attachment_id,filename) VALUES($1,'1','att1','contract.pdf') RETURNING id`, [msg])).rows[0].id);

  S.note = await addSuggestion(pool, project, { type: "ADD_PROJECT_NOTE", threadId: sharedThread, payload: { note: "note" } });
  S.financial = await addSuggestion(pool, project, { type: "FLAG_FINANCIAL_EVENT", threadId: sharedThread, supported: false, restrictedFinancial: true, payload: { note: "Client says they paid" } });
  S.contract = await addSuggestion(pool, project, { type: "CHANGE_PROJECT_DEADLINE", threadId: sharedThread, contractual: true, targetType: "project", targetId: project, payload: { dueDate: "2027-03-01" }, snapshot: { due_date: null } });
  S.deadline = await addSuggestion(pool, project, { type: "CHANGE_TASK_DEADLINE", threadId: sharedThread, targetType: "task", targetId: taskMine, payload: { dueAt: "2027-01-05T17:00:00.000Z" }, snapshot: { due_at: null } });
  S.myStatus = await addSuggestion(pool, project, { type: "CHANGE_TASK_STATUS", threadId: sharedThread, targetType: "task", targetId: taskMine, payload: { status: "IN_PROGRESS" }, snapshot: { status: "TODO" } });
  S.theirStatus = await addSuggestion(pool, project, { type: "CHANGE_TASK_STATUS", threadId: sharedThread, targetType: "task", targetId: taskTheirs, payload: { status: "DONE" }, snapshot: { status: "TODO" } });
  S.milestone = await addSuggestion(pool, project, { type: "UPDATE_MILESTONE", threadId: sharedThread, targetType: "milestone", targetId: milestone, payload: { dueDate: "2027-01-20" }, snapshot: { due_date: "2027-01-10", title: "Launch" } });
  S.otherProject = await addSuggestion(pool, other, { type: "ADD_PROJECT_NOTE", threadId: otherThread, payload: { note: "other" } });
});
after(async () => { await db.db.close(); });

describe("mail (IDOR)", () => {
  test("another member's private thread is 404 for everyone else, admins and owners included", async () => {
    const { threadDetail } = await mailbox();
    assert.equal((await threadDetail(U.pm, privateThread)).owner, true);
    for (const id of ["owner", "admin", "pmNoFin", "member", "fin", "outsider"]) await assert.rejects(threadDetail(U[id], privateThread), is404, id);
    for (const id of ["pm", "member", "admin"]) await assert.rejects(threadDetail(U[id], otherThread), is404, id);
    await assert.rejects(threadDetail(U.pm, "999999"), is404);
    await assert.rejects(threadDetail(U.pm, "abc"), is404);
  });

  test("a shared thread is readable by that project's members (and admins, who see every project), not by others", async () => {
    const { threadDetail } = await mailbox();
    for (const id of ["member", "fin", "admin", "owner"]) assert.equal((await threadDetail(U[id], sharedThread)).messages[0].body_text, "Project matter", id);
    await assert.rejects(threadDetail(U.outsider, sharedThread), is404);
  });

  test("attachment of a private thread: the download route's access check (requireThreadView on its thread) refuses non-owners", async () => {
    const { requireThreadView } = await access();
    const row = (await db.pool.query(`SELECT m.thread_id FROM email_attachment a JOIN email_message m ON m.id=a.message_id WHERE a.id=$1`, [attachmentId])).rows[0];
    assert.equal(String(row.thread_id), privateThread);
    assert.equal((await requireThreadView(U.pm, String(row.thread_id))).owner, true);
    for (const id of ["admin", "member", "outsider"]) await assert.rejects(requireThreadView(U[id], String(row.thread_id)), is404, id);
  });

  test("only the owner can change sharing; members get 403 on a thread they can see, 404 otherwise", async () => {
    const { assignThread, ignoreThread, unlinkThread } = await mailbox();
    await assert.rejects(assignThread(U.member, sharedThread, [project], true), is403);
    await assert.rejects(assignThread(U.outsider, privateThread, [other], true), is404);
    await assert.rejects(ignoreThread(U.admin, privateThread), is404);
    await assert.rejects(unlinkThread(U.member, sharedThread, project), is403, "a plain member cannot remove a shared thread");
  });
});

describe("suggestions", () => {
  test("another project's suggestion is 404 (read, approve, reject, revert, feedback)", async () => {
    const s = await suggestions();
    await assert.rejects(s.getSuggestion(U.member, S.otherProject), is404);
    await assert.rejects(s.approveSuggestion(U.pm, S.otherProject), is404);
    await assert.rejects(s.rejectSuggestion(U.pm, S.otherProject, "REJECT"), is404);
    await assert.rejects(s.revertSuggestion(U.pm, S.otherProject), is404);
    await assert.rejects(s.feedbackSuggestion(U.pm, S.otherProject, "USEFUL"), is404);
    await assert.rejects(s.getSuggestion(U.pm, "not-an-id"), is404);
    assert.ok(!(await s.listSuggestions(U.pm)).suggestions.some((x) => x.id === S.otherProject));
    assert.equal((await s.listSuggestions(U.pm, { projectId: other })).suggestions.length, 0);
  });

  test("restricted financial items: invisible to non-finance members, visible to finance members, PMs with the grant and admins", async () => {
    const s = await suggestions();
    for (const id of ["member", "pmNoFin", "assignee"]) {
      await assert.rejects(s.getSuggestion(U[id], S.financial), is404, id);
      await assert.rejects(s.approveSuggestion(U[id], S.financial), is404, id);
      assert.ok(!(await s.listSuggestions(U[id], { projectId: project })).suggestions.some((x) => x.id === S.financial), id);
    }
    for (const id of ["fin", "pm", "admin", "owner"]) assert.equal((await s.getSuggestion(U[id], S.financial)).suggestion.type, "FLAG_FINANCIAL_EVENT", id);
    const { projectCommunications } = await mailbox();
    assert.equal((await projectCommunications(U.member, project)).suggestionCounts.PENDING, 6, "counts exclude restricted items");
    assert.equal((await projectCommunications(U.fin, project)).suggestionCounts.PENDING, 7);
  });

  test("contractual items need finance access to approve, even for an editor", async () => {
    const s = await suggestions();
    const asSeen = await s.getSuggestion(U.pmNoFin, S.contract);
    assert.equal(asSeen.canApprove, false);
    assert.match(String(asSeen.approveBlockedReason), /finance/);
    await assert.rejects(s.approveSuggestion(U.pmNoFin, S.contract), (e: unknown) => is403(e) && /financial or contractual/.test((e as Error).message));
    await assert.rejects(s.rejectSuggestion(U.member, S.contract, "REJECT"), is403);
  });

  test("a MEMBER cannot approve task changes, but the assignee may change their own task's status", async () => {
    const s = await suggestions();
    await assert.rejects(s.approveSuggestion(U.member, S.deadline), (e: unknown) => is403(e) && /edit access/.test((e as Error).message));
    await assert.rejects(s.approveSuggestion(U.assignee, S.deadline), is403, "assignee may not move their own deadline");
    await assert.rejects(s.approveSuggestion(U.assignee, S.theirStatus), is403, "not their task");
    await assert.rejects(s.approveSuggestion(U.member, S.milestone), is403);
    const res = await s.approveSuggestion(U.assignee, S.myStatus);
    assert.equal(res.status, "APPLIED");
    assert.equal((await db.pool.query(`SELECT status FROM project_task WHERE id=$1`, [taskMine])).rows[0].status, "IN_PROGRESS");
    // notes are approvable by any member who can comment
    assert.equal((await s.approveSuggestion(U.member, S.note)).status, "APPLIED");
  });

  test("a FINANCE member can acknowledge a financial event; nothing in finance changes", async () => {
    const s = await suggestions();
    const res = await s.approveSuggestion(U.fin, S.financial);
    assert.equal(res.status, "APPLIED");
    assert.deepEqual(res.result, { acknowledged: true, mutated: false });
    const tables = (await db.pool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('project_contract','project_fee','project_charge','project_payment','project_financial_summary')`)).rows.map((r) => String(r.table_name));
    assert.equal(tables.length, 5);
    for (const t of tables) assert.equal(await count(db.pool, `SELECT count(*) FROM "${t}"`), 0, `${t} must stay untouched`);
  });
});

describe("immediate loss of access", () => {
  test("removing a membership revokes thread and suggestion access at once", async () => {
    const { pool } = db;
    const s = await suggestions();
    const { threadDetail } = await mailbox();
    const sid = await addSuggestion(pool, project, { type: "ADD_PROJECT_NOTE", threadId: sharedThread, payload: { note: "x" } });
    assert.equal((await threadDetail(U.leaver, sharedThread)).messages.length, 1);
    assert.ok((await s.getSuggestion(U.leaver, sid)).suggestion);
    await pool.query(`DELETE FROM project_member WHERE project_id=$1 AND user_id='leaver'`, [project]);
    await assert.rejects(threadDetail(U.leaver, sharedThread), is404);
    await assert.rejects(s.getSuggestion(U.leaver, sid), is404);
    await assert.rejects(s.approveSuggestion(U.leaver, sid), is404);
    assert.equal((await s.listSuggestions(U.leaver)).suggestions.length, 0);
  });

  test("a disabled account cannot approve even with a session-held role; a demoted PM loses edit rights", async () => {
    const { pool } = db;
    const s = await suggestions();
    const sid = await addSuggestion(pool, project, { type: "ADD_PROJECT_NOTE", threadId: sharedThread, payload: { note: "x" } });
    await pool.query(`UPDATE app_user_role SET disabled_at=now() WHERE user_id='pmNoFin'`);
    await assert.rejects(s.approveSuggestion(U.pmNoFin, sid), is403);
    await pool.query(`UPDATE app_user_role SET disabled_at=NULL WHERE user_id='pmNoFin'`);
    const ms = await addSuggestion(pool, project, { type: "UPDATE_MILESTONE", targetType: "milestone", targetId: milestone, payload: { title: "Go live" }, snapshot: { title: "Launch", due_date: "2027-01-10" } });
    await pool.query(`UPDATE app_user_role SET role='MEMBER' WHERE user_id='pmNoFin'`);
    await assert.rejects(s.approveSuggestion(U.pmNoFin, ms), is403, "role is re-read from the database, not trusted from the session");
  });
});
