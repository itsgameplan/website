import { strict as assert } from "node:assert";
import { after, before, describe, test } from "node:test";
import type { AppUser } from "@/lib/permissions";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addProject, addThread, addUser, enableAll, shareThread } from "../helpers/seed";
import { addLiveConnection, addSuggestion, asJson, count } from "../helpers/intel";

let db: Awaited<ReturnType<typeof installTestDatabase>>;
let pm: AppUser, member: AppUser, fin: AppUser, admin: AppUser;
let project: string, conn: string;
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const outbound: unknown[] = [];

before(async () => {
  enableAll();
  db = await installTestDatabase();
  const { pool } = db;
  pm = await addUser(pool, "pm", "PROJECT_MANAGER");
  member = await addUser(pool, "mem", "MEMBER");
  fin = await addUser(pool, "fin", "FINANCE");
  admin = await addUser(pool, "adm", "ADMIN");
  project = await addProject(pool, "fu-2026", "Follow Up Project", "Client", [{ id: "pm", canEdit: true }, { id: "mem" }, { id: "fin" }]);
  conn = await addLiveConnection(pool, "pm");
  // any network call (e.g. sending mail) would go through Google fetch: record it so we can prove nothing is sent
  (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(async (input, init) => { outbound.push([String(input), init?.method]); return new Response("{}", { status: 500 }); });
});
after(async () => { (await import("@/lib/intelligence/google-oauth")).setGoogleFetchForTests(null); await db.db.close(); });

describe("follow-up scan", () => {
  test("suggests a follow-up for an inbound question with no later reply; never claims it is unanswered; never sends anything", async () => {
    const { pool } = db;
    const asked = (await addThread(pool, conn, [{ from: "pat@client.example", subject: "Logo files", body: "Thanks for the draft.\nCould you send the logo files in SVG?", sentAt: daysAgo(5) }])).threadId;
    const replied = (await addThread(pool, conn, [
      { from: "pat@client.example", subject: "Fonts", body: "Can you share the fonts?", sentAt: daysAgo(6) },
      { from: "pm@gameplan.example", subject: "Re: Fonts", body: "Attached.", direction: "OUTBOUND", sentAt: daysAgo(5) },
    ])).threadId;
    const recent = (await addThread(pool, conn, [{ from: "pat@client.example", subject: "Colours", body: "Could you confirm the colours?", sentAt: daysAgo(1) }])).threadId;
    const statement = (await addThread(pool, conn, [{ from: "pat@client.example", subject: "FYI", body: "The board meets next week.", sentAt: daysAgo(5) }])).threadId;
    const unshared = (await addThread(pool, conn, [{ from: "pat@client.example", subject: "Private", body: "Can you call me?", sentAt: daysAgo(5) }])).threadId;
    for (const t of [asked, replied, recent, statement]) await shareThread(pool, t, project);
    void unshared;

    const { scanFollowUps } = await import("@/lib/intelligence/followups");
    assert.deepEqual(await scanFollowUps(), { created: 1 });
    const rows = (await pool.query(`SELECT thread_id, type, status, title, description, evidence, original_payload FROM ai_project_suggestion WHERE type='CREATE_FOLLOW_UP'`)).rows;
    assert.equal(rows.length, 1);
    const s = rows[0];
    assert.equal(String(s.thread_id), asked);
    assert.equal(s.status, "PENDING");
    assert.match(String(s.description), /may still need a reply/);
    assert.match(String(s.description), /may have been answered elsewhere/);
    assert.ok(!/\b(is|was|remains) (still )?unanswered\b|\bno reply was sent\b|\bnobody (has )?replied\b/i.test(`${s.title} ${s.description}`), "never asserts the mail is unanswered");
    assert.equal(asJson<{ quote: string }[]>(s.evidence)[0].quote, "Could you send the logo files in SVG?");
    assert.equal(await scanFollowUps().then((r) => r.created), 0, "idempotent");
    assert.deepEqual(outbound, [], "no network call, no email sent");
    assert.equal(await count(pool, `SELECT count(*) FROM project_task WHERE title LIKE 'Follow up%'`), 0, "only a suggestion: nothing created until approved");
    assert.equal(await count(pool, `SELECT count(*) FROM project_notification WHERE kind='AI_FOLLOW_UP' AND user_id='mem'`), 0, "editors only");
    assert.equal(await count(pool, `SELECT count(*) FROM project_notification WHERE kind='AI_FOLLOW_UP' AND user_id='pm'`), 1);
  });

  test("dismissed follow-ups are not re-created", async () => {
    const { pool } = db;
    await pool.query(`UPDATE ai_project_suggestion SET status='DISMISSED' WHERE type='CREATE_FOLLOW_UP'`);
    const { scanFollowUps } = await import("@/lib/intelligence/followups");
    assert.equal((await scanFollowUps()).created, 0);
  });
});

describe("withdraw and retention", () => {
  test("withdrawing a shared thread unshares it, dismisses pending suggestions and scrubs their evidence, deletes analyses", async () => {
    const { pool } = db;
    const t = (await addThread(pool, conn, [{ from: "pat@client.example", subject: "Contract", body: "CONFIDENTIAL terms here." }])).threadId;
    await shareThread(pool, t, project);
    await pool.query(`INSERT INTO intelligence_analysis(thread_id,project_id,content_hash,prompt_version,provider,model,status,summary) VALUES($1,$2,'h','v','mock','mock','COMPLETED','CONFIDENTIAL summary')`, [t, project]);
    const quote = [{ emailRef: "E1", messageId: "1", quote: "CONFIDENTIAL terms here." }];
    const pending = await addSuggestion(pool, project, { type: "ADD_PROJECT_NOTE", threadId: t, evidence: quote });
    const { threadDetail, unlinkThread } = await import("@/lib/intelligence/mailbox");
    assert.ok(await threadDetail(member, t));
    await unlinkThread(pm, t, project);
    assert.deepEqual((await pool.query(`SELECT status, shared FROM project_email_link WHERE thread_id=$1`, [t])).rows[0], { status: "REJECTED", shared: false });
    const p = (await pool.query(`SELECT status, evidence FROM ai_project_suggestion WHERE id=$1`, [pending])).rows[0];
    assert.deepEqual([p.status, asJson(p.evidence)], ["DISMISSED", []]);
    assert.equal(await count(pool, `SELECT count(*) FROM intelligence_analysis WHERE thread_id=$1`, [t]), 0);
    await assert.rejects(threadDetail(member, t), (e: { status?: number }) => e.status === 404);
    const { listSuggestions } = await import("@/lib/intelligence/suggestions");
    const visible = JSON.stringify((await listSuggestions(member, { projectId: project, view: "all" })).suggestions);
    assert.ok(!visible.includes("CONFIDENTIAL"), "no quote of withdrawn mail remains visible");
  });

  test("withdrawing also scrubs quotes from already-decided suggestions", async () => {
    const { pool } = db;
    const t = (await addThread(pool, conn, [{ from: "pat@client.example", subject: "Terms", body: "SECRET clause text." }])).threadId;
    await shareThread(pool, t, project);
    await addSuggestion(pool, project, { type: "ADD_PROJECT_NOTE", threadId: t, status: "APPLIED", evidence: [{ emailRef: "E1", messageId: "1", quote: "SECRET clause text." }] });
    const { unlinkThread } = await import("@/lib/intelligence/mailbox");
    await unlinkThread(pm, t, project);
    const { listSuggestions } = await import("@/lib/intelligence/suggestions");
    const visible = JSON.stringify((await listSuggestions(member, { projectId: project, view: "all" })).suggestions);
    assert.ok(!visible.includes("SECRET clause"), "quote of a withdrawn thread still visible to project members");
  });

  test("retention sweep deletes mail past the retention window, old OAuth states, push receipts and finished jobs", async () => {
    const { pool } = db;
    const old = (await addThread(pool, conn, [{ from: "pat@client.example", subject: "Ancient", body: "OLD mail", sentAt: "2025-01-01T00:00:00Z" }])).threadId;
    const fresh = (await addThread(pool, conn, [{ from: "pat@client.example", subject: "Fresh", body: "new mail", sentAt: daysAgo(2) }])).threadId;
    const decided = await addSuggestion(pool, project, { type: "ADD_PROJECT_NOTE", threadId: old, status: "APPLIED", evidence: [{ emailRef: "E1", messageId: "1", quote: "OLD mail" }] });
    await pool.query(`INSERT INTO email_oauth_state(state_hash,user_id,code_verifier_ciphertext,expires_at) VALUES('old','pm','x',now() - interval '2 days'),('new','pm','x',now() + interval '5 minutes')`);
    await pool.query(`INSERT INTO gmail_push_event(pubsub_message_id,email_address,history_id,received_at) VALUES('old','a@b.example','1',now() - interval '20 days'),('new','a@b.example','2',now())`);
    await pool.query(`INSERT INTO intelligence_job(kind,status,updated_at) VALUES('DIGEST','SUCCEEDED',now() - interval '20 days'),('DIGEST','DEAD',now() - interval '20 days'),('DIGEST','SUCCEEDED',now())`);
    const { retentionSweep } = await import("@/lib/intelligence/retention");
    const res = await retentionSweep();
    assert.equal(res.threadsDeleted, 1);
    assert.equal(await count(pool, `SELECT count(*) FROM email_thread WHERE id=$1`, [old]), 0);
    assert.equal(await count(pool, `SELECT count(*) FROM email_thread WHERE id=$1`, [fresh]), 1);
    const s = (await pool.query(`SELECT status, evidence, thread_id FROM ai_project_suggestion WHERE id=$1`, [decided])).rows[0];
    assert.deepEqual([s.status, asJson(s.evidence), s.thread_id], ["APPLIED", [], null], "audit row kept without quotes");
    assert.deepEqual((await pool.query(`SELECT state_hash FROM email_oauth_state ORDER BY 1`)).rows.map((r) => r.state_hash), ["new"]);
    assert.deepEqual((await pool.query(`SELECT pubsub_message_id FROM gmail_push_event ORDER BY 1`)).rows.map((r) => r.pubsub_message_id), ["new"]);
    assert.deepEqual((await pool.query(`SELECT status FROM intelligence_job ORDER BY status`)).rows.map((r) => r.status), ["DEAD", "SUCCEEDED"], "dead letters are kept for the runbook");
  });
});

describe("digest", () => {
  test("informational only: per-recipient counts, finance items only for finance roles, no email text, no state change", async () => {
    const { pool } = db;
    await pool.query(`DELETE FROM ai_project_suggestion`);
    await pool.query(`DELETE FROM project_notification`);
    await addSuggestion(pool, project, { type: "ADD_PROJECT_RISK", priority: "HIGH", title: "Risk with CONFIDENTIAL detail" });
    await addSuggestion(pool, project, { type: "ADD_PROJECT_NOTE" });
    await addSuggestion(pool, project, { type: "FLAG_FINANCIAL_EVENT", supported: false, restrictedFinancial: true });
    const before = JSON.stringify((await pool.query(`SELECT id, status, updated_at FROM ai_project_suggestion ORDER BY id`)).rows);
    const { buildDigest, sendDigests } = await import("@/lib/intelligence/digest");
    const forMember = await buildDigest("mem", "MEMBER", "DAILY");
    assert.deepEqual([forMember.pending, forMember.high], [2, 1]);
    assert.equal((await buildDigest("fin", "FINANCE", "DAILY")).pending, 3);
    assert.equal((await buildDigest("adm", "ADMIN", "DAILY")).pending, 3);
    assert.equal((await buildDigest("pm", "PROJECT_MANAGER", "DAILY")).pending, 2, "PM without the finance grant");
    assert.deepEqual(await sendDigests("DAILY"), { sent: 4 });
    const notes = (await pool.query(`SELECT user_id, kind, title FROM project_notification ORDER BY user_id`)).rows;
    assert.ok(notes.every((n) => n.kind === "AI_DIGEST"));
    assert.ok(notes.every((n) => !String(n.title).includes("CONFIDENTIAL")), "only counts, never suggestion or email text");
    assert.match(String(notes.find((n) => n.user_id === "mem")!.title), /2 pending \(1 high priority\)/);
    assert.equal(JSON.stringify((await pool.query(`SELECT id, status, updated_at FROM ai_project_suggestion ORDER BY id`)).rows), before, "digest changes nothing");
    assert.deepEqual(await sendDigests("MANAGEMENT"), { sent: 1 }, "management digest goes to owners/admins only");
    assert.deepEqual(outbound, []);
    void pm; void fin; void admin;
  });

  test("dashboard summary counts pending suggestions (columns shared with project are qualified)", async () => {
    const { pool } = db;
    await pool.query(`DELETE FROM ai_project_suggestion`);
    await addSuggestion(pool, project, { type: "ADD_PROJECT_RISK", priority: "HIGH" });
    await addSuggestion(pool, project, { type: "CREATE_FOLLOW_UP" });
    await addSuggestion(pool, project, { type: "ADD_PROJECT_NOTE", status: "APPLIED" });
    const { intelligenceSummary } = await import("@/lib/intelligence/mailbox");
    const s = await intelligenceSummary({ id: "adm", role: "ADMIN" } as AppUser);
    assert.deepEqual({ pending: s?.pending, high: s?.high, risks: s?.risks, followups: s?.followups }, { pending: 2, high: 1, risks: 1, followups: 1 });
    assert.equal((await intelligenceSummary({ id: "adm", role: "ADMIN" } as AppUser, project))?.pending, 2);
  });
});
