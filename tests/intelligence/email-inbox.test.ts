import { strict as assert } from "node:assert";
import { after, before, beforeEach, describe, test } from "node:test";
import type { AppUser } from "@/lib/permissions";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addProject, addThread, addUser, enableAll } from "../helpers/seed";
import { addLiveConnection, asJson, count, FakeGoogle } from "../helpers/intel";

/**
 * Messages → Email: the member's own inbox with its filters, AI briefs (mock provider) and their one-click
 * actions, replies sent in-thread from the member's Gmail, notifications for new mail, and tracked project email.
 * Every address and message here is synthetic.
 */
const SEND = "https://www.googleapis.com/auth/gmail.send";
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let owner: AppUser, other: AppUser;
let acme: string, conn: string;
let ask: string, news: string, answered: string;

const inbox = () => import("@/lib/intelligence/email-inbox");
const status = (e: unknown) => (e as { status?: number }).status;
const tok = () => `tok_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;

before(async () => {
  enableAll();
  process.env.GMAIL_SEND_ENABLED = "true";
  db = await installTestDatabase();
  const { pool } = db;
  owner = await addUser(pool, "owner", "ADMIN", "Olive Owner");
  other = await addUser(pool, "other", "ADMIN", "Otto Other");
  acme = await addProject(pool, "acme-web-2026", "Acme Website", "Acme", [{ id: "owner", canEdit: true }]);
  conn = await addLiveConnection(pool, "owner", { approvedDomains: ["acme.example"], allowAi: true, allowSharing: false });
  ask = (await addThread(pool, conn, [{ from: "pat@acme.example", to: ["owner@gameplan.example"], subject: "Acme Website launch date", body: "Hi Olive,\nCan you confirm the launch date for the Acme Website? Please send the updated plan.\nThanks, Pat", sentAt: "2026-12-10T10:00:00Z" }])).threadId;
  news = (await addThread(pool, conn, [{ from: "newsletter@news.example", to: ["owner@gameplan.example"], subject: "Weekly digest", body: "This week in tech. Unsubscribe at any time.", sentAt: "2026-12-09T10:00:00Z" }])).threadId;
  answered = (await addThread(pool, conn, [
    { from: "lee@beta.example", to: ["owner@gameplan.example"], subject: "Invoice", body: "Could you resend the invoice?", sentAt: "2026-12-08T10:00:00Z" },
    { from: "owner@gameplan.example", to: ["lee@beta.example"], subject: "Re: Invoice", body: "Sent, see attached.", direction: "OUTBOUND", sentAt: "2026-12-08T12:00:00Z" },
  ])).threadId;
  await pool.query(`UPDATE email_message SET from_name='Pat Client' WHERE thread_id=$1`, [ask]);
});
after(async () => { (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(null); delete process.env.GMAIL_SEND_ENABLED; await db.db.close(); });

describe("inbox", () => {
  test("lists only the member's own threads; someone without a connection sees none", async () => {
    const { emailInbox } = await inbox();
    const mine = await emailInbox(owner, { view: "all" });
    assert.ok(mine.connected);
    assert.deepEqual(mine.threads.map((t) => t.id).sort(), [ask, news, answered].sort());
    assert.deepEqual(mine.counts, { inbox: 2, all: 3, done: 1 });
    const theirs = await emailInbox(other, { view: "all" });
    assert.equal(theirs.connected, false);
    await assert.rejects((await inbox()).emailThread(other, ask), (e) => status(e) === 404 || status(e) === 403);
  });

  test("Needs reply holds threads where the other side wrote last", async () => {
    const { emailInbox } = await inbox();
    const waiting = await emailInbox(owner, { view: "inbox" });
    assert.ok(waiting.connected);
    assert.deepEqual(waiting.threads.map((t) => t.id).sort(), [ask, news].sort());
    const done = await emailInbox(owner, { view: "done" });
    assert.ok(done.connected);
    assert.deepEqual(done.threads.map((t) => t.id), [answered]);
  });

  test("filters: domain, approved domains only, search, project", async () => {
    const { emailInbox } = await inbox();
    const ids = async (q: Parameters<typeof emailInbox>[1]) => { const r = await emailInbox(owner, { view: "all", ...q }); assert.ok(r.connected); return r.threads.map((t) => t.id); };
    assert.deepEqual(await ids({ domain: "beta.example" }), [answered]);
    assert.deepEqual(await ids({ approvedOnly: true }), [ask]);
    assert.deepEqual(await ids({ q: "digest" }), [news]);
    assert.deepEqual((await ids({ project: "none" })).sort(), [ask, news, answered].sort());
    assert.deepEqual(await ids({ project: acme }), []);
    const all = await emailInbox(owner, { view: "all" });
    assert.ok(all.connected);
    assert.equal(all.domains.find((d) => d.domain === "acme.example")?.approved, true);
    assert.equal(all.domains.find((d) => d.domain === "news.example")?.approved, false);
    assert.ok(!all.domains.some((d) => d.domain === "gameplan.example"), "the member's own domain is not a facet");
  });
});

describe("AI brief", () => {
  test("one-sentence summary and one recommended action; stored and reused while the thread is unchanged", async () => {
    const { ensureBrief } = await inbox();
    const brief = await ensureBrief(owner, ask);
    assert.equal(brief.needsReply, true);
    assert.match(brief.summary, /Pat Client wrote/);
    assert.deepEqual(brief.actions.map((a) => a.type), ["REPLY"]);
    assert.equal(brief.fresh, true);
    const calls = await count(db.pool, `SELECT count(*) FROM ai_usage_record WHERE purpose='email:brief'`);
    await ensureBrief(owner, ask);
    assert.equal(await count(db.pool, `SELECT count(*) FROM ai_usage_record WHERE purpose='email:brief'`), calls, "no second model call");
    await db.pool.query(`UPDATE email_thread_brief SET content_hash=(SELECT content_hash FROM email_thread WHERE id=$1) WHERE thread_id=$1`, [ask]);
    assert.equal((await (await inbox()).emailThread(owner, ask)).brief?.fresh, false, "a brief in the older, longer format is rewritten when opened");
    await ensureBrief(owner, ask, true);
    assert.equal(await count(db.pool, `SELECT count(*) FROM ai_usage_record WHERE purpose='email:brief'`), calls + 1);
  });

  test("a newsletter needs no reply, and Ignore is recommended", async () => {
    const brief = await (await inbox()).ensureBrief(owner, news);
    assert.equal(brief.needsReply, false);
    assert.deepEqual(brief.actions.map((a) => a.type), ["IGNORE_SENDER"]);
  });

  test("a reply is drafted on request only, for the owner only, and nothing is stored or sent", async () => {
    const { draftReply } = await inbox();
    const sent = await count(db.pool, `SELECT count(*) FROM email_thread_reply`);
    const { draft } = await draftReply(owner, ask);
    assert.match(draft, /^Hi Pat,/);
    assert.equal(await count(db.pool, `SELECT count(*) FROM ai_usage_record WHERE purpose='email:draft'`), 1);
    assert.equal(await count(db.pool, `SELECT count(*) FROM email_thread_reply`), sent);
    await assert.rejects(draftReply(other, ask), (e) => status(e) === 404 || status(e) === 403);
    await db.pool.query(`UPDATE email_sync_preference SET allow_ai_processing=false WHERE connection_id=$1`, [conn]);
    try { await assert.rejects(draftReply(owner, ask), /Allow AI processing/); } finally { await db.pool.query(`UPDATE email_sync_preference SET allow_ai_processing=true WHERE connection_id=$1`, [conn]); }
  });

  test("needs the member's permission and the workspace flag", async () => {
    const { ensureBrief } = await inbox();
    await db.pool.query(`UPDATE email_sync_preference SET allow_ai_processing=false WHERE connection_id=$1`, [conn]);
    await assert.rejects(ensureBrief(owner, ask, true), /Allow AI processing/);
    await db.pool.query(`UPDATE email_sync_preference SET allow_ai_processing=true WHERE connection_id=$1`, [conn]);
    process.env.CLAUDE_EMAIL_PROCESSING_ENABLED = "false";
    try { await assert.rejects(ensureBrief(owner, ask, true), /not enabled/); } finally { process.env.CLAUDE_EMAIL_PROCESSING_ENABLED = "true"; }
    await assert.rejects(ensureBrief(other, ask), (e) => status(e) === 404 || status(e) === 403);
  });

  test("normaliseBrief keeps one possible action, skipping unknown and already filed projects", async () => {
    const { normaliseBrief } = await inbox();
    const refs = new Map([["P1", { id: "11", title: "One" }], ["P2", { id: "12", title: "Two" }]]);
    const act = (type: string, projectRef: string | null, taskTitle: string | null = null) => ({ type, label: type, detail: "", projectRef, taskTitle });
    const best = (needsReply: boolean, actions: unknown[], linked: string[] = ["11"]) => normaliseBrief({ summary: "s", needsReply, urgency: "NORMAL", actions } as never, refs, linked).actions.map((a) => [a.type, a.projectId]);
    assert.deepEqual(best(false, [act("ASSIGN_PROJECT", "P9"), act("ASSIGN_PROJECT", "P1"), act("ASSIGN_PROJECT", "P2")]), [["ASSIGN_PROJECT", "12"]]);
    assert.deepEqual(best(false, [act("CREATE_TASK", null, "Do it")]), [["CREATE_TASK", "11"]]);
    assert.deepEqual(best(true, [act("ASSIGN_PROJECT", "P2")]), [["REPLY", null]], "an expected answer comes first");
    assert.deepEqual(best(false, [act("REPLY", null)]), [["MARK_DONE", null]], "there is always a recommendation");
  });
});

describe("one-click actions", () => {
  test("file under a project: shared with it and listed in its communications", async () => {
    const { runThreadAction, emailInbox } = await inbox();
    await runThreadAction(owner, ask, { action: "assign", projectId: acme });
    const link = (await db.pool.query(`SELECT status, shared FROM project_email_link WHERE thread_id=$1 AND project_id=$2`, [ask, acme])).rows[0];
    assert.deepEqual([link.status, link.shared], ["CONFIRMED", true]);
    const filed = await emailInbox(owner, { view: "all", project: acme });
    assert.ok(filed.connected);
    assert.deepEqual(filed.threads.map((t) => t.id), [ask]);
    const comms = await (await import("@/lib/intelligence/mailbox")).projectCommunications(owner, acme);
    assert.ok(comms.threads.some((t: { id: unknown }) => String(t.id) === ask));
  });

  test("create a task on the project", async () => {
    const out = await (await inbox()).runThreadAction(owner, ask, { action: "task", projectId: acme, title: "Send the updated plan" }) as { taskId: unknown };
    const task = (await db.pool.query(`SELECT title, description FROM project_task WHERE id=$1`, [String(out.taskId)])).rows[0];
    assert.equal(task.title, "Send the updated plan");
    assert.match(String(task.description), /From email: Acme Website launch date/);
  });

  test("mark done and back; other members cannot act on the thread", async () => {
    const { runThreadAction, emailInbox } = await inbox();
    await runThreadAction(owner, news, { action: "done" });
    let waiting = await emailInbox(owner, { view: "inbox" });
    assert.ok(waiting.connected && !waiting.threads.some((t) => t.id === news));
    await runThreadAction(owner, news, { action: "undone" });
    waiting = await emailInbox(owner, { view: "inbox" });
    assert.ok(waiting.connected && waiting.threads.some((t) => t.id === news));
    await assert.rejects(runThreadAction(other, news, { action: "done" }), (e) => status(e) === 404 || status(e) === 403);
    await assert.rejects(runThreadAction(owner, news, { action: "nope" }), /Unknown action/);
  });
});

describe("reply from Gmail", () => {
  let google: FakeGoogle;
  beforeEach(async () => {
    google = new FakeGoogle();
    (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(google.fetch);
  });

  test("blocked until the send permission is granted", async () => {
    const { threadReplyContext, sendThreadReply, SendBlockedError } = await import("@/lib/intelligence/gmail-send");
    const ctx = await threadReplyContext(owner, ask);
    assert.deepEqual([ctx.canSend, ctx.reason, ctx.to], [false, "needs_send_permission", "pat@acme.example"]);
    await assert.rejects(sendThreadReply(owner, ask, { body: "Hello", clientToken: tok() }), SendBlockedError);
    assert.equal(google.sent.length, 0);
  });

  test("sends once, in the thread, to the latest sender, and the thread leaves Needs reply", async () => {
    await db.pool.query(`UPDATE email_connection SET granted_scopes=array_append(granted_scopes,$2) WHERE id=$1`, [conn, SEND]);
    const { sendThreadReply } = await import("@/lib/intelligence/gmail-send");
    const token = tok();
    // a recipient in the request is ignored: it always goes to the latest sender stored for the thread
    const out = await sendThreadReply(owner, ask, { body: "Hi Pat,\nLaunch is on the 20th.", clientToken: token, to: "evil@attacker.example" } as never);
    assert.equal(out.to, "pat@acme.example");
    assert.equal(google.sent.length, 1);
    const gmailThread = (await db.pool.query(`SELECT gmail_thread_id FROM email_thread WHERE id=$1`, [ask])).rows[0].gmail_thread_id;
    assert.equal(google.sent[0].threadId, gmailThread);
    assert.match(google.sent[0].mime, /\r\nTo: pat@acme\.example\r\n/);
    assert.match(google.sent[0].mime, /\r\nSubject: Re: Acme Website launch date\r\n/);
    assert.match(google.sent[0].mime, /\r\nIn-Reply-To: </);
    assert.doesNotMatch(google.sent[0].mime, /attacker/);
    const again = await sendThreadReply(owner, ask, { body: "Hi Pat,\nLaunch is on the 20th.", clientToken: token });
    assert.equal(again.duplicate, true);
    assert.equal(google.sent.length, 1, "the same click never sends twice");
    const waiting = await (await inbox()).emailInbox(owner, { view: "inbox" });
    assert.ok(waiting.connected && !waiting.threads.some((t) => t.id === ask));
    await assert.rejects(sendThreadReply(other, ask, { body: "Hi", clientToken: tok() }), (e) => status(e) === 404);
  });
});

describe("notifications for new mail", () => {
  test("a brief that needs a reply notifies the owner once, linking to the thread", async () => {
    const { briefAndNotify } = await inbox();
    const fresh = (await addThread(db.pool, conn, [{ from: "sam@acme.example", to: ["owner@gameplan.example"], subject: "Contract question", body: "Hello,\nCould you tell me when the contract will be ready?", sentAt: new Date().toISOString() }])).threadId;
    const out = await briefAndNotify(fresh);
    assert.deepEqual([out.status, out.notified, out.briefed], ["COMPLETED", true, true]);
    const n = (await db.pool.query(`SELECT kind, title, href FROM project_notification WHERE user_id='owner' AND kind LIKE 'EMAIL_%' ORDER BY id DESC LIMIT 1`)).rows[0];
    assert.equal(n.kind, "EMAIL_REPLY_NEEDED");
    assert.match(String(n.title), /Contract question/);
    assert.equal(n.href, `/admin?view=email&thread=${fresh}`);
    assert.equal(await count(db.pool, `SELECT count(*) FROM project_notification WHERE user_id='other'`), 0);
  });

  test("with AI off the owner is still told about new mail, without a brief", async () => {
    const { briefAndNotify } = await inbox();
    await db.pool.query(`UPDATE email_sync_preference SET allow_ai_processing=false WHERE connection_id=$1`, [conn]);
    try {
      const fresh = (await addThread(db.pool, conn, [{ from: "kim@acme.example", to: ["owner@gameplan.example"], subject: "Hello there", body: "Can we talk?", sentAt: new Date().toISOString() }])).threadId;
      const out = await briefAndNotify(fresh);
      assert.deepEqual([out.status, out.briefed], ["COMPLETED", false]);
      assert.equal(await count(db.pool, `SELECT count(*) FROM email_thread_brief WHERE thread_id=$1`, [fresh]), 0);
      assert.ok(await count(db.pool, `SELECT count(*) FROM project_notification WHERE user_id='owner' AND kind='EMAIL_NEW'`) >= 1);
    } finally { await db.pool.query(`UPDATE email_sync_preference SET allow_ai_processing=true WHERE connection_id=$1`, [conn]); }
  });

  test("an ignored thread is skipped", async () => {
    const t = (await addThread(db.pool, conn, [{ from: "x@spam.example", to: ["owner@gameplan.example"], subject: "Spam", body: "Buy now?" }])).threadId;
    await db.pool.query(`UPDATE email_thread SET match_state='IGNORED' WHERE id=$1`, [t]);
    assert.equal((await (await inbox()).briefAndNotify(t)).status, "SKIPPED");
  });
});

describe("tracked project email", () => {
  test("tracking an address files its threads under the project, shared, without the general sharing setting", async () => {
    const { setTracking, projectCommunications } = await import("@/lib/intelligence/mailbox");
    const { matchThread } = await import("@/lib/intelligence/matching-store");
    const before = (await addThread(db.pool, conn, [{ from: "zed@zeta.example", to: ["owner@gameplan.example"], subject: "Quarterly numbers", body: "Numbers attached." }])).threadId;
    const out = await setTracking(owner, acme, { value: "Zed@Zeta.example" });
    assert.deepEqual([out.tracked, out.kind, out.value, out.rematched], [true, "ADDRESS", "zed@zeta.example", 1]);
    assert.equal(await count(db.pool, `SELECT count(*) FROM intelligence_job WHERE kind='MATCH_THREAD' AND payload->>'threadId'=$1`, [before]), 1, "existing mail is queued for filing");

    const result = (await matchThread(before))!;
    assert.deepEqual(result.autoAssign, [acme]);
    const link = (await db.pool.query(`SELECT status, shared FROM project_email_link WHERE thread_id=$1 AND project_id=$2`, [before, acme])).rows[0];
    assert.deepEqual([link.status, link.shared], ["CONFIRMED", true]);

    const comms = await projectCommunications(owner, acme);
    const tracked = comms.tracked.find((t: { value: string }) => t.value === "zed@zeta.example");
    assert.equal(tracked?.threads, 1);
    assert.ok(comms.threads.some((t: { id: unknown }) => String(t.id) === before));

    // the tracked address also widens what the tracker's sync brings in
    const { projectTrackedSources } = await import("@/lib/contact-emails");
    assert.ok(asJson<{ addresses: string[] }>(await projectTrackedSources("owner")).addresses.includes("zed@zeta.example"));

    await setTracking(owner, acme, { id: tracked!.id, track: false });
    assert.ok(!(await projectCommunications(owner, acme)).tracked.some((t: { value: string }) => t.value === "zed@zeta.example"));
  });

  test("domains are accepted, junk is rejected, and it needs project edit access", async () => {
    const { setTracking } = await import("@/lib/intelligence/mailbox");
    assert.equal((await setTracking(owner, acme, { value: "@omega.example" })).kind, "DOMAIN");
    await assert.rejects(setTracking(owner, acme, { value: "not an address" }), /email address/);
    const viewer = await addUser(db.pool, "viewer", "MEMBER", "Vi Viewer");
    await db.pool.query(`INSERT INTO project_member(project_id,user_id,can_edit) VALUES($1,'viewer',false)`, [acme]);
    await assert.rejects(setTracking(viewer, acme, { value: "a@b.example" }), /edit access/);
  });
});
