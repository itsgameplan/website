import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import type { AppUser } from "@/lib/permissions";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addProject, addThread, addUser, enableAll } from "../helpers/seed";
import { addLiveConnection, count } from "../helpers/intel";

/**
 * matching-store: persistence of match results, owner-only visibility until a link is confirmed AND shared,
 * manual corrections (assign / unlink / ignore) overriding future matching, auto-assign only with rule + opt-in.
 */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let owner: AppUser, member: AppUser, admin: AppUser, outsider: AppUser;
let acme: string, beta: string, secret: string, conn: string;

const store = () => import("@/lib/intelligence/matching-store");
const mailbox = () => import("@/lib/intelligence/mailbox");
const access = () => import("@/lib/intelligence/access");
const link = async (threadId: string, projectId: string) => (await db.pool.query(`SELECT status, source, shared, score FROM project_email_link WHERE thread_id=$1 AND project_id=$2`, [threadId, projectId])).rows[0];
const threadRow = async (threadId: string) => (await db.pool.query(`SELECT match_state, privacy_tier FROM email_thread WHERE id=$1`, [threadId])).rows[0];

before(async () => {
  enableAll();
  db = await installTestDatabase();
  const { pool } = db;
  owner = await addUser(pool, "owner", "PROJECT_MANAGER", "Olive Owner");
  member = await addUser(pool, "member", "MEMBER", "Mo Member");
  admin = await addUser(pool, "admin", "ADMIN", "Ada Admin");
  outsider = await addUser(pool, "outsider", "MEMBER", "Out Sider");
  acme = await addProject(pool, "acme-web-2026", "Acme Website", "Acme", [{ id: "owner", canEdit: true }, { id: "member" }]);
  beta = await addProject(pool, "beta-app-2026", "Beta App", "Beta", [{ id: "owner", canEdit: true }, { id: "member" }]);
  secret = await addProject(pool, "secret-2026", "Secret Project", "Hidden", [{ id: "outsider" }]);
  await pool.query(`INSERT INTO project_contact(project_id,kind,value) VALUES($1,'DOMAIN','acme.example'),($2,'ADDRESS','lee@beta.example')`, [acme, beta]);
  conn = await addLiveConnection(pool, "owner", { approvedDomains: ["acme.example", "beta.example"], allowSharing: false });
});
after(async () => { await db.db.close(); });

test("a suggested match is visible only to the mailbox owner", async () => {
  const { threadId } = await addThread(db.pool, conn, [{ from: "pat@acme.example", to: ["owner@gameplan.example"], subject: "Homepage copy", body: "Here is the homepage copy." }]);
  const result = (await (await store()).matchThread(threadId))!;
  assert.equal(result.action, "CONFIRM");
  assert.deepEqual(await link(threadId, acme), { status: "SUGGESTED", source: "AUTO", shared: false, score: 82 });
  assert.deepEqual(await threadRow(threadId), { match_state: "SUGGESTED", privacy_tier: "PRIVATE" });
  const { canViewThread } = await access();
  for (const u of [member, admin, outsider]) assert.deepEqual(await canViewThread(u, threadId), { owner: false, projectIds: [] }, u.id);
  const { listInbox, projectCommunications, threadDetail } = await mailbox();
  assert.equal((await listInbox(owner)).threads.find((t) => t.id === threadId)?.links[0].status, "SUGGESTED");
  assert.equal((await listInbox(member)).threads.length, 0, "the inbox is per mailbox");
  assert.equal((await projectCommunications(member, acme)).threads.length, 0);
  await assert.rejects(threadDetail(admin, threadId), (e: { status?: number }) => e.status === 404);
  assert.equal(await count(db.pool, `SELECT count(*) FROM intelligence_job WHERE kind='ANALYZE_THREAD'`), 0, "nothing analysed before sharing");
});

test("owner confirms without sharing → still private; confirms with sharing → project members see it", async () => {
  const { threadId } = await addThread(db.pool, conn, [{ from: "pat@acme.example", to: ["owner@gameplan.example"], subject: "Logo", body: "New logo attached." }]);
  await (await store()).matchThread(threadId);
  const { assignThread, projectCommunications, threadDetail } = await mailbox();
  await assignThread(owner, threadId, [acme], false);
  assert.deepEqual(await link(threadId, acme), { status: "CONFIRMED", source: "MANUAL", shared: false, score: 100 });
  assert.equal((await threadRow(threadId)).privacy_tier, "SHARING_AUTHORIZED");
  await assert.rejects(threadDetail(member, threadId), (e: { status?: number }) => e.status === 404);

  await assignThread(owner, threadId, [acme], true);
  assert.equal((await link(threadId, acme)).shared, true);
  assert.equal((await threadRow(threadId)).privacy_tier, "PROJECT_SHARED");
  const detail = await threadDetail(member, threadId);
  assert.equal(detail.owner, false);
  assert.equal(detail.messages[0].body_text, "New logo attached.");
  assert.deepEqual(detail.links.map((l) => l.project_id), [acme], "non-owners only see links to their projects");
  assert.ok((await projectCommunications(member, acme)).threads.some((t) => t.id === threadId));
  assert.equal(await count(db.pool, `SELECT count(*) FROM intelligence_job WHERE kind='ANALYZE_THREAD' AND payload->>'threadId'=$1`, [threadId]), 1, "analysis queued after sharing");
  assert.equal(await count(db.pool, `SELECT count(*) FROM project_matching_rule WHERE kind='THREAD' AND owner_user_id='owner' AND project_id=$1`, [acme]), 1, "correction remembered as a rule");
});

test("manual corrections override future matching: unlink stays rejected, re-matching never re-suggests it", async () => {
  const { threadId } = await addThread(db.pool, conn, [{ from: "pat@acme.example", to: ["owner@gameplan.example"], subject: "Acme Website invoice question", body: "Question about acme-web-2026." }]);
  await (await store()).matchThread(threadId);
  assert.equal((await link(threadId, acme)).status, "SUGGESTED");
  const { unlinkThread, assignThread } = await mailbox();
  await unlinkThread(owner, threadId, acme);
  assert.equal((await link(threadId, acme)).status, "REJECTED");
  const again = (await (await store()).matchThread(threadId))!;
  assert.equal(again.candidates.some((c) => c.projectId === acme), false);
  assert.equal((await link(threadId, acme)).status, "REJECTED", "never flipped back by matching");
  assert.equal((await threadRow(threadId)).match_state, "UNASSIGNED");
  // the owner can still assign it by hand to a different project
  await assignThread(owner, threadId, [beta], false);
  await (await store()).matchThread(threadId);
  assert.equal((await link(threadId, beta)).status, "CONFIRMED", "confirmed links are never downgraded");
});

test("ignore rules: ignoring a sender ignores their future threads", async () => {
  const { pool } = db;
  const first = await addThread(pool, conn, [{ from: "promo@beta.example", to: ["owner@gameplan.example"], subject: "Offers", body: "Our offers." }]);
  const { ignoreThread } = await mailbox();
  await ignoreThread(owner, first.threadId, "sender");
  assert.equal((await threadRow(first.threadId)).match_state, "IGNORED");
  const second = await addThread(pool, conn, [{ from: "promo@beta.example", to: ["owner@gameplan.example"], subject: "More offers about Beta App", body: "More." }]);
  const r = (await (await store()).matchThread(second.threadId))!;
  assert.equal(r.action, "IGNORE");
  assert.equal((await threadRow(second.threadId)).match_state, "IGNORED");
  assert.equal(await count(pool, `SELECT count(*) FROM project_email_link WHERE thread_id=$1`, [second.threadId]), 0);
  await assert.rejects(ignoreThread(member, second.threadId, "domain"), (e: { status?: number }) => e.status === 404, "only the owner manages their mailbox");
});

test("auto-assign needs an auto-share rule AND the owner's sharing opt-in; then it is shared and queued for analysis", async () => {
  const { pool } = db;
  const { addMatchingEntry } = await mailbox();
  await addMatchingEntry(owner, beta, { kind: "REFERENCE", value: "BETA-PO-4471", personal: true, autoShare: true });
  const t1 = await addThread(pool, conn, [{ from: "lee@beta.example", to: ["owner@gameplan.example"], subject: "BETA-PO-4471 signed", body: "PO attached." }]);
  await (await store()).matchThread(t1.threadId);
  assert.equal((await link(t1.threadId, beta)).status, "SUGGESTED", "owner has not opted in to sharing");

  await pool.query(`UPDATE email_sync_preference SET allow_project_sharing=true WHERE connection_id=$1`, [conn]);
  const t2 = await addThread(pool, conn, [{ from: "lee@beta.example", to: ["owner@gameplan.example"], subject: "BETA-PO-4471 delivery", body: "Delivery dates." }]);
  const r = (await (await store()).matchThread(t2.threadId))!;
  assert.equal(r.action, "AUTO_ASSIGN");
  assert.deepEqual(await link(t2.threadId, beta), { status: "CONFIRMED", source: "RULE", shared: true, score: 100 });
  assert.deepEqual(await threadRow(t2.threadId), { match_state: "ASSIGNED", privacy_tier: "PROJECT_SHARED" });
  assert.equal(await count(pool, `SELECT count(*) FROM intelligence_job WHERE kind='ANALYZE_THREAD' AND payload->>'threadId'=$1`, [t2.threadId]), 1);
  await pool.query(`UPDATE email_sync_preference SET allow_project_sharing=false WHERE connection_id=$1`, [conn]);
});

test("rules and assignments respect project access", async () => {
  const { pool } = db;
  const { addMatchingEntry, assignThread, removeMatchingEntry, projectMatching } = await mailbox();
  await assert.rejects(addMatchingEntry(member, acme, { kind: "DOMAIN", value: "evil.example" }), (e: { status?: number }) => e.status === 403);
  const personal = await addMatchingEntry(member, acme, { kind: "KEYWORD", value: "lighthouse", autoShare: true });
  assert.equal(personal.personal, true, "a non-editor's rule is personal");
  assert.equal(await count(pool, `SELECT count(*) FROM project_matching_rule WHERE value='lighthouse' AND owner_user_id='member' AND auto_share=true`), 1);
  await addMatchingEntry(owner, acme, { kind: "KEYWORD", value: "shared keyword", autoShare: true });
  assert.equal(await count(pool, `SELECT count(*) FROM project_matching_rule WHERE value='shared keyword' AND owner_user_id IS NULL AND auto_share=false`), 1, "project-wide rules never auto-share someone's mail");
  await assert.rejects(addMatchingEntry(outsider, acme, { kind: "KEYWORD", value: "x-y-z" }), (e: { status?: number }) => e.status === 404);
  await assert.rejects(addMatchingEntry(owner, acme, { kind: "ADDRESS", value: "not-an-email" }), (e: { status?: number }) => e.status === 400);
  // another member cannot see or delete my personal rule
  const mine = (await projectMatching(member, acme)).rules.find((r) => r.value === "lighthouse")!;
  assert.ok(!(await projectMatching(owner, acme)).rules.some((r) => r.value === "lighthouse"));
  await assert.rejects(removeMatchingEntry(owner, acme, { type: "rule", id: mine.id }), (e: { status?: number }) => e.status === 404);
  // cannot assign mail to a project you cannot see
  const { threadId } = await addThread(pool, conn, [{ from: "pat@acme.example", subject: "x", body: "y" }]);
  await assert.rejects(assignThread(owner, threadId, [secret], true), (e: { status?: number }) => e.status === 404);
  await assert.rejects(assignThread(owner, threadId, ["1; DROP TABLE project"], true), (e: { status?: number }) => e.status === 400);
});
