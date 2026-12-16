import { strict as assert } from "node:assert";
import { after, before, beforeEach, describe, test } from "node:test";
import type { AiSuggestion } from "@/lib/intelligence/ai/schemas";
import { addClient, approvePlan, automate, connect, emailThread, reply, suggestionsOf, tasksOf } from "../helpers/communication";
import { asJson, count } from "../helpers/intel";
import { dev, lib, PHONE, phone, pm, setup, type Bench } from "../helpers/scripted-ai";

/** Automatic tasks, scope and duplicates. Numbers are the acceptance tests of the Wave 5 brief. */
let t: Bench;
before(async () => { t = await setup(); });
after(async () => { await t.close(); });
beforeEach(async () => { await t.fresh(); });

describe("automatic tasks", () => {
  test("01, 31: a clear request in the approved scope becomes a task, with its source, an activity entry without a person, and a notice to the editors", async () => {
    const w = await t.workspace();
    await t.say(() => [{ ...phone, proposedAssigneeRef: "U1", proposedDate: "2026-12-24" }]);
    const { out } = await t.mail(w.id, `${PHONE} Ideally by 2026-12-24.`);
    assert.deepEqual([out.status, out.automatic], ["COMPLETED", 1]);
    const [task] = await t.created(w.id);
    assert.deepEqual([task.title, task.status, task.assignee_id, task.due_at, Number(task.weight)], ["Add a phone number field to the booking form", "TODO", null, null, 3], "no person and no date are ever decided by the AI");
    assert.match(String(task.description), /This date is not agreed/);
    assert.match(String(task.description), /Acceptance criteria:\n- It works on a phone/);
    const src = (await t.pool.query(`SELECT * FROM project_task_source WHERE task_id=$1`, [task.id])).rows[0];
    assert.deepEqual([src.relation, src.source_type, src.automatic], ["CREATED", "EMAIL", true]);
    const act = (await t.pool.query(`SELECT actor_id, metadata FROM project_activity WHERE project_id=$1 AND action='task.created'`, [w.id])).rows[0];
    assert.equal(act.actor_id, null);
    assert.equal(asJson<{ automatic: boolean }>(act.metadata).automatic, true);
    const told = (await t.pool.query(`SELECT user_id FROM project_notification WHERE kind='AI_TASK_CREATED' AND project_id=$1 ORDER BY user_id`, [w.id])).rows.map((r) => r.user_id);
    assert.deepEqual(told, ["lead", "pm"]);
  });

  test("02: an acknowledgement is not even sent to the AI", async () => {
    const w = await t.workspace();
    await t.say(() => [phone]);
    const { out } = await t.mail(w.id, "Thank you very much!");
    assert.deepEqual([out.status, out.reason, t.seen.length], ["SKIPPED", "nothing to analyse", 0]);
    const { isCourtesy } = await import("@/lib/intelligence/messages-text");
    for (const words of ["OK", "Yes, approved", "Great, go ahead", "تمام موافق", "Thanks! Can you help?", "Thanks, update the help page"]) assert.equal(isCourtesy(words), false, words);
  });

  test("03: a concern becomes an investigation, whatever title the AI gave it", async () => {
    const w = await t.workspace();
    await t.say(() => [{ title: "Fix the slow database", intent: "PERFORMANCE_ISSUE", scopeRefs: ["S5"] }]);
    await t.mail(w.id, "The website feels slower than it did last week.");
    assert.equal((await t.created(w.id))[0].title, "Investigate: Fix the slow database");
  });

  test("06: three requests in one message become three tasks", async () => {
    const w = await t.workspace();
    await t.mail(w.id, "Please add a children field to the booking form, change the email address on the contact page and translate the home page into Arabic.");
    assert.equal((await t.created(w.id)).length, 3);
  });

  test("33: review-only creates nothing, and the workspace switch does the same", async () => {
    for (const [mode, flag, reason] of [["REVIEW_ONLY", "true", "REVIEW_MODE"], ["AUTO_CREATE_SAFE_TASKS", "false", "AUTO_SWITCHED_OFF"]] as const) {
      const w = await t.workspace({ mode });
      process.env.AI_AUTO_TASKS_ENABLED = flag;
      await t.say(() => [phone]);
      await t.mail(w.id);
      assert.equal((await t.created(w.id)).length, 0);
      const [s] = await suggestionsOf(t.pool, w.id);
      assert.deepEqual([s.status, s.review_reasons], ["PENDING", [reason]]);
    }
  });

  test("34: switched off, no message of the project leaves GamePlan", async () => {
    const w = await t.workspace({ mode: "DISABLED" });
    await t.say(() => [phone]);
    assert.equal((await t.mail(w.id)).out.status, "SKIPPED");
    const client = await addClient(t.pool, w.id, "off@client.example");
    await t.comment(w.id, client.id, PHONE);
    assert.equal((await (await lib()).analyzeDiscussion(w.id)).status, "SKIPPED");
    assert.equal(t.seen.length, 0);
  });

  test("a project without settings works as before: email suggests, discussions are not read", async () => {
    const w = await t.workspace();
    await t.pool.query(`DELETE FROM project_automation WHERE project_id=$1`, [w.id]);
    await t.say(() => [phone]);
    await t.mail(w.id);
    assert.equal((await t.created(w.id)).length, 0);
    assert.equal((await suggestionsOf(t.pool, w.id)).length, 1);
    const client = await addClient(t.pool, w.id, "plain@client.example");
    await t.comment(w.id, client.id, PHONE);
    assert.equal(await count(t.pool, `SELECT count(*) FROM communication_event WHERE project_id=$1 AND comment_id IS NOT NULL`, [w.id]), 0);
  });

  test("each safety rule holds back an otherwise perfect answer", async () => {
    const cases: { reason: string; change?: Partial<AiSuggestion>; body?: string; from?: "stranger" | "team" }[] = [
      { reason: "UNSURE", change: { confidence: 0.5 } }, { reason: "UNCLEAR", change: { clear: false } }, { reason: "CONFLICTING", change: { contradictions: ["shorter and longer"] } },
      { reason: "POSSIBLE_DUPLICATE", change: { match: "POSSIBLE", similarTaskRef: "T1" } }, { reason: "SCOPE_UNCLEAR", change: { scopeImpact: "UNKNOWN" } }, { reason: "SCOPE_UNCLEAR", change: { scopeRefs: [] } },
      { reason: "SCOPE_UNCLEAR", change: { scopeRefs: ["S99"] } }, { reason: "SCOPE_UNCLEAR", change: { scopeRefs: ["S3"] } }, { reason: "NEEDS_DECISION", change: { intent: "DEADLINE_REQUEST" } },
      { reason: "UNKNOWN_SENDER", from: "stranger" }, { reason: "FROM_TEAM", from: "team" }, { reason: "MONEY", body: `${PHONE} We paid the invoice.` }, { reason: "CONTRACT" },
    ];
    for (const c of cases) {
      const w = await t.workspace();
      await t.say(() => ({ categories: c.reason === "CONTRACT" ? ["CONTRACTUAL"] : ["REQUEST"], suggestions: [{ ...phone, ...c.change }] }));
      await t.mail(w.id, c.body, c.from);
      assert.equal((await t.created(w.id)).length, 0, c.reason);
      const [s] = await suggestionsOf(t.pool, w.id);
      assert.ok((s.review_reasons as string[]).includes(c.reason), `${c.reason}: ${s.review_reasons}`);
    }
  });

  test("only messages written after the switch was turned on count, and only while the project is being worked on", async () => {
    const w = await t.workspace();
    await automate(t.pool, w.id, undefined, { since: new Date(Date.now() + 60_000).toISOString() });
    await t.say(() => [phone]);
    await t.mail(w.id);
    assert.deepEqual((await suggestionsOf(t.pool, w.id))[0].review_reasons, ["BEFORE_ACTIVATION"]);
    for (const status of ["PLANNED", "ON_HOLD", "COMPLETED"]) {
      const x = await t.workspace();
      await t.pool.query(`UPDATE project SET status=$2 WHERE id=$1`, [x.id, status]);
      await t.mail(x.id);
      assert.deepEqual((await suggestionsOf(t.pool, x.id))[0].review_reasons, ["PROJECT_NOT_ACTIVE"], status);
    }
  });

  test("the daily limit stops a flood", async () => {
    const w = await t.workspace();
    const words = ["phone", "fax", "children", "breakfast", "parking", "airport", "smoking", "birthday", "passport", "arrival", "language", "country"];
    await t.say(() => words.map((x) => ({ title: `Repair ${x} ${x}list ${x}menu`, intent: "BUG_REPORT" })));
    await t.mail(w.id);
    assert.equal((await t.created(w.id)).length, 10);
    assert.equal(await count(t.pool, `SELECT count(*) FROM ai_project_suggestion WHERE project_id=$1 AND 'DAILY_LIMIT' = ANY(review_reasons)`, [w.id]), 2);
  });
});

describe("scope and progress", () => {
  const board = async (id: string) => (await t.pool.query(`SELECT count(*)::int AS n, sum(weight)::int AS w FROM project_task WHERE project_id=$1`, [id])).rows[0];

  test("09, 10: excluded work is flagged and stays out of the progress, even when the AI calls it in scope; approving it with a task adds it", async () => {
    const w = await t.workspace(), was = await board(w.id);
    await t.say(() => [{ title: "Add online payment integration", intent: "NEW_REQUIREMENT", scopeImpact: "IN_SCOPE", scopeRefs: ["S1"], weight: 13 }]);
    await t.mail(w.id, "Please add online payment integration to the website.");
    const [s] = await suggestionsOf(t.pool, w.id);
    assert.deepEqual([s.type, s.scope, s.status], ["FLAG_SCOPE_CHANGE", "OUT_OF_SCOPE", "PENDING"]);
    assert.deepEqual(await board(w.id), was);
    assert.equal((await (await lib()).approveSuggestion(pm, String(s.id), { edited: { addTask: "YES", weight: "8" } })).status, "APPLIED");
    const [task] = await t.created(w.id);
    assert.deepEqual([task.title, Number(task.weight)], ["Add online payment integration", 8]);
  });

  test("a scope change is recorded by anyone on the project, but only an editor can put it on the board", async () => {
    const w = await t.workspace(), { approveSuggestion } = await lib();
    await t.say(() => [{ title: "Build a loyalty programme", scopeImpact: "POSSIBLY_OUT_OF_SCOPE" }]);
    await t.mail(w.id, "Please build a loyalty programme.");
    const [s] = await suggestionsOf(t.pool, w.id);
    assert.equal(s.scope, "POTENTIAL_SCOPE_CHANGE");
    await assert.rejects(approveSuggestion(dev, String(s.id), { edited: { addTask: "YES" } }), /project edit access|cannot approve/);
    assert.equal((await approveSuggestion(dev, String(s.id))).status, "APPLIED");
    assert.equal((await t.created(w.id)).length, 0);
  });

  test("11: without an approved plan the AI's word on scope is worth nothing; 36: a plan in review or cancelled is not approved", async () => {
    const w = await t.workspace({ plan: false });
    await approvePlan(t.pool, w.id, undefined, "READY", null);
    await approvePlan(t.pool, w.id, { approved: ["Phone number field"], excluded: [] }, "CANCELLED", null);
    await t.say(() => [phone]);
    await t.mail(w.id);
    assert.equal(t.seen[0].scope, null);
    const [s] = await suggestionsOf(t.pool, w.id);
    assert.deepEqual([s.scope, s.status, s.review_reasons], ["UNCERTAIN", "PENDING", ["NO_APPROVED_PLAN"]]);
  });

  test("the newest approved revision counts", async () => {
    const w = await t.workspace();
    await approvePlan(t.pool, w.id, { approved: ["Contact page"], excluded: ["Phone number field"] }, "APPLIED", 2);
    await t.say(() => [phone]);
    await t.mail(w.id);
    assert.deepEqual(t.seen[0].scope!.approved.map((x) => x.text), ["Contact page"]);
    assert.equal((await suggestionsOf(t.pool, w.id))[0].scope, "OUT_OF_SCOPE");
  });
});

describe("the same thing said twice", () => {
  const refTo = (title: string) => (i: { tasks: { ref: string; title: string }[] }) => i.tasks.find((x) => x.title === title)!.ref;

  test("04, 32: the same email in two mailboxes, analysed again and again, makes one task and one notice", async () => {
    const w = await t.workspace(), { analyzeThread } = await lib(), other = await connect(t.pool, "lead");
    await t.say(() => [phone]);
    const { thread } = await t.mail(w.id);
    await analyzeThread(await emailThread(t.pool, other, w.id, [{ body: PHONE }]), w.id);
    await t.pool.query(`UPDATE email_thread SET content_hash='x' || content_hash WHERE id=$1`, [thread]);
    await analyzeThread(thread, w.id);
    assert.equal((await t.created(w.id)).length, 1);
    assert.equal(t.seen.length, 1, "the copy and the repeat cost nothing");
    assert.equal(await count(t.pool, `SELECT count(*) FROM project_notification WHERE kind='AI_TASK_CREATED' AND project_id=$1 AND user_id='pm'`, [w.id]), 1);
  });

  test("05: an old request quoted in a new message is neither new text nor usable as evidence", async () => {
    const w = await t.workspace(), { analyzeThread } = await lib();
    await t.say(() => [phone]);
    const { thread } = await t.mail(w.id);
    await reply(t.pool, t.conn, thread, { body: `Thanks, the colours are lovely now.\n${PHONE}` });
    await t.say((i) => [{ ...phone, title: "Add telephone box", evidence: [{ messageRef: i.emails[0].ref, quote: PHONE }] }]);
    const out = await analyzeThread(thread, w.id);
    assert.equal(t.seen[0].emails[1].text, "Thanks, the colours are lovely now.");
    assert.deepEqual(t.seen[0].emails.map((e) => e.isNew), [false, true]);
    assert.equal(out.rejected![0].reason, "only repeats messages that were handled before");
    assert.equal((await t.created(w.id)).length, 1);
  });

  test("07: a message about an existing task is attached to it; the task and the progress stay as they are", async () => {
    const w = await t.workspace(), id = w.tasks.get("Set up the photo gallery")!;
    await t.pool.query(`UPDATE project_task SET assignee_id='dev' WHERE id=$1`, [id]);
    const was = (await tasksOf(t.pool, w.id)).length;
    await t.say((i) => [{ type: "LINK_TO_TASK", title: "Gallery again", intent: "FOLLOW_UP", match: "SAME", targetTaskRef: refTo("Set up the photo gallery")(i) }]);
    await t.mail(w.id, "Any news on the photo gallery?");
    assert.equal((await tasksOf(t.pool, w.id)).length, was);
    assert.deepEqual((await t.pool.query(`SELECT relation, automatic FROM project_task_source WHERE task_id=$1`, [id])).rows, [{ relation: "EVIDENCE", automatic: true }]);
    const told = (await t.pool.query(`SELECT user_id FROM project_notification WHERE kind='AI_TASK_UPDATE' AND project_id=$1`, [w.id])).rows.map((r) => r.user_id);
    assert.deepEqual(told, ["dev"], "the person on the task");
  });

  test("a new request is not buried in a task that only shares its subject", async () => {
    const w = await t.workspace();
    await t.say((i) => [{ type: "LINK_TO_TASK", title: "Rooms page", intent: "FOLLOW_UP", match: "SAME", targetTaskRef: refTo("Design the rooms page")(i) }]);
    await t.mail(w.id, "Please add the new suite to the rooms page design.");
    const [s] = await suggestionsOf(t.pool, w.id);
    assert.deepEqual([s.status, s.review_reasons], ["PENDING", ["POSSIBLE_DUPLICATE"]]);
  });

  test("08: a possible duplicate waits, shows the task, and can be attached to it", async () => {
    const w = await t.workspace({ tasks: [{ title: "Add a phone field to the booking form", status: "TODO" }] }), { listSuggestions, linkSuggestionToTask } = await lib();
    await t.say(() => [phone]); // the AI says there is no match; GamePlan's own comparison disagrees
    await t.mail(w.id);
    const { suggestions: [s] } = await listSuggestions(pm, { projectId: w.id, view: "duplicates" });
    assert.equal(s.similar_task_title, "Add a phone field to the booking form");
    assert.deepEqual(s.review_reasons, ["POSSIBLE_DUPLICATE"]);
    const other = await t.workspace({ tasks: [{ title: "Elsewhere", status: "TODO" }] });
    await assert.rejects(linkSuggestionToTask(pm, s.id, other.tasks.get("Elsewhere")), /Task not found/);
    await assert.rejects(linkSuggestionToTask(dev, s.id, s.similar_task_id), /edit access/);
    await linkSuggestionToTask(pm, s.id, s.similar_task_id);
    await assert.rejects(linkSuggestionToTask(pm, s.id, s.similar_task_id), /already decided/);
    assert.equal((await tasksOf(t.pool, w.id)).length, 1);
    assert.equal(await count(t.pool, `SELECT count(*) FROM project_task_source WHERE project_id=$1 AND relation='EVIDENCE'`, [w.id]), 1);
  });

  test("the same request while the first still waits adds evidence to it, and withdrawing that email takes its quote away", async () => {
    const w = await t.workspace({ mode: "REVIEW_ONLY" });
    await t.say(() => [phone]);
    await t.mail(w.id);
    const { thread } = await t.mail(w.id, "Reminder, please add the phone number field to our booking form.");
    const quotes = async () => { const all = await suggestionsOf(t.pool, w.id); assert.equal(all.length, 1); return asJson<unknown[]>(all[0].evidence).length; };
    assert.equal(await quotes(), 2);
    await (await import("@/lib/intelligence/retention")).removeSharedTraces(thread, w.id);
    assert.equal(await quotes(), 1);
  });

  test("25: finished work that is reported again waits for a person and stays finished", async () => {
    const w = await t.workspace(), done = w.tasks.get("Fix newsletter signup confirmation")!;
    await t.say((i) => [{ type: "LINK_TO_TASK", title: "Broken again", intent: "BUG_REPORT", match: "SAME", targetTaskRef: refTo("Fix newsletter signup confirmation")(i) }]);
    await t.mail(w.id, "The newsletter signup confirmation is broken again.");
    const [s] = await suggestionsOf(t.pool, w.id);
    assert.deepEqual([s.type, s.status, asJson<{ status: string }>(s.original_payload).status], ["CHANGE_TASK_STATUS", "PENDING", "TODO"]);
    assert.deepEqual((await t.pool.query(`SELECT status, completed_at IS NOT NULL AS kept FROM project_task WHERE id=$1`, [done])).rows[0], { status: "DONE", kept: true });
  });

  test("21: two workers at once make one task", async () => {
    const w = await t.workspace(), { applyAutomatic, analyzeThread } = await lib();
    await t.say(() => [phone]);
    const a = await emailThread(t.pool, t.conn, w.id, [{ body: PHONE }]), b = await emailThread(t.pool, t.conn, w.id, [{ body: "We need a phone number field on the booking form, please add it." }]);
    await Promise.allSettled([analyzeThread(a, w.id), analyzeThread(b, w.id), applyAutomatic(w.id), applyAutomatic(w.id)]);
    await applyAutomatic(w.id);
    assert.equal((await t.created(w.id)).length, 1);
  });

  test("22: a worker that dies between the answer and the task leaves exactly one task once it runs again", async () => {
    const w = await t.workspace(), { analyzeThread } = await lib();
    await t.say(() => [phone]);
    const { thread } = await t.mail(w.id), [s] = await suggestionsOf(t.pool, w.id);
    await t.pool.query(`DELETE FROM project_task WHERE id=(SELECT task_id FROM project_task_source WHERE suggestion_id=$1)`, [s.id]);
    await t.pool.query(`UPDATE ai_project_suggestion SET status='PENDING', automatic='READY', execution_result=NULL, executed_at=NULL WHERE id=$1`, [s.id]);
    await analyzeThread(thread, w.id);
    await analyzeThread(thread, w.id);
    assert.equal((await t.created(w.id)).length, 1);
    assert.equal(t.seen.length, 1, "the paid answer is used again");
    await assert.rejects(t.pool.query(`INSERT INTO project_task_source(project_id,task_id,relation,source_type,suggestion_id) VALUES($1,$2,'CREATED','EMAIL',$3)`, [w.id, w.tasks.get("Set up the photo gallery"), s.id]), /unique|duplicate/i, "the database refuses a second task for one suggestion");
  });

  test("a failure in the middle of creating the task leaves nothing behind", async () => {
    const w = await t.workspace(), { applyAutomatic } = await lib();
    await t.say(() => [phone]);
    await t.pool.query(`ALTER TABLE project_task_source ADD CONSTRAINT boom CHECK (source_type <> 'EMAIL') NOT VALID`);
    try { await assert.rejects(t.mail(w.id)); } finally { await t.pool.query(`ALTER TABLE project_task_source DROP CONSTRAINT boom`); }
    assert.equal((await t.created(w.id)).length, 0);
    assert.equal(await count(t.pool, `SELECT count(*) FROM project_notification WHERE kind='AI_TASK_CREATED' AND project_id=$1`, [w.id]), 0);
    await applyAutomatic(w.id);
    assert.equal((await t.created(w.id)).length, 1);
  });
});
