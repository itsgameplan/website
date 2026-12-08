import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addProject, addUser, enableAll } from "../helpers/seed";
import { count } from "../helpers/intel";

let db: Awaited<ReturnType<typeof installTestDatabase>>;
let p1: string, p2: string;
before(async () => {
  enableAll();
  db = await installTestDatabase();
  const { pool } = db;
  await addUser(pool, "pm", "PROJECT_MANAGER");
  await addUser(pool, "pmf", "PROJECT_MANAGER");
  await addUser(pool, "mem", "MEMBER");
  await addUser(pool, "fin", "FINANCE");
  await addUser(pool, "adm", "ADMIN");
  await addUser(pool, "gone", "PROJECT_MANAGER");
  await addUser(pool, "busy", "MEMBER");
  p1 = await addProject(pool, "n-one-2026", "Notify One", "Client", [{ id: "pm", canEdit: true }, { id: "pmf", canEdit: false, finance: true }, { id: "mem" }, { id: "fin" }, { id: "adm" }, { id: "gone", canEdit: true }]);
  p2 = await addProject(pool, "n-two-2026", "Notify Two", "Client", [{ id: "pm", canEdit: true }]);
  await pool.query(`UPDATE app_user_role SET disabled_at=now() WHERE user_id='gone'`);
});
after(async () => { await db.db.close(); });

test("grouping: same kind + project + unread within 12h updates one row with a counter", async () => {
  const { notifyUser } = await import("@/lib/intelligence/notify");
  const { pool } = db;
  assert.equal(await notifyUser("mem", p1, "AI_SUGGESTION", "First\nline", "/a"), "created");
  assert.equal(await notifyUser("mem", p1, "AI_SUGGESTION", "Second", "/b"), "grouped");
  assert.equal(await notifyUser("mem", p1, "AI_SUGGESTION", "Third", "/c"), "grouped");
  const rows = (await pool.query(`SELECT title, href FROM project_notification WHERE user_id='mem' AND kind='AI_SUGGESTION'`)).rows;
  assert.deepEqual(rows, [{ title: "Third (3 updates)", href: "/c" }]);
  // other project or other kind → separate row; newline stripped from titles
  assert.equal(await notifyUser("mem", p2, "AI_SUGGESTION", "Other project", "/d"), "created");
  assert.equal(await notifyUser("mem", p1, "AI_BLOCKER", "Blocker", "/e"), "created");
  // once read, the next one is a new row
  await pool.query(`UPDATE project_notification SET read_at=now() WHERE user_id='mem'`);
  assert.equal(await notifyUser("mem", p1, "AI_SUGGESTION", "Fresh", "/f"), "created");
  // outside the 12h window → new row
  await pool.query(`UPDATE project_notification SET read_at=NULL, created_at=now() - interval '13 hours' WHERE user_id='mem'`);
  assert.equal(await notifyUser("mem", p1, "AI_SUGGESTION", "Later", "/g"), "created");
  assert.equal(await count(pool, `SELECT count(*) FROM project_notification WHERE title LIKE '%\n%'`), 0);
});

test("rate limit: at most 30 new intelligence notifications per user per hour (grouping still updates)", async () => {
  const { notifyUser } = await import("@/lib/intelligence/notify");
  const { pool } = db;
  for (let i = 0; i < 30; i++) await pool.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href,read_at) VALUES('busy',$1,'AI_SUGGESTION',$2,'/x',now())`, [p1, `n${i}`]);
  assert.equal(await notifyUser("busy", p1, "AI_BLOCKER", "One more", "/y"), "rate_limited");
  assert.equal(await notifyUser("busy", null, "GMAIL_SYNC_FAILED", "Sync failing", "/z"), "rate_limited");
  assert.equal(await count(pool, `SELECT count(*) FROM project_notification WHERE user_id='busy'`), 30);
  // non-intelligence notifications do not count towards the cap
  await pool.query(`UPDATE project_notification SET kind='TASK_ASSIGNMENT' WHERE user_id='busy'`);
  assert.equal(await notifyUser("busy", p1, "AI_BLOCKER", "Now allowed", "/y"), "created");
});

test("notifyProjectMembers: finance-only, editors-only, excluded actor, disabled users skipped", async () => {
  const { notifyProjectMembers } = await import("@/lib/intelligence/notify");
  const { pool } = db;
  await pool.query(`DELETE FROM project_notification`);
  const who = async (kind: string) => (await pool.query(`SELECT user_id FROM project_notification WHERE kind=$1 ORDER BY user_id`, [kind])).rows.map((r) => r.user_id);
  await notifyProjectMembers(p1, "AI_SUGGESTION", "all", "/x");
  assert.deepEqual(await who("AI_SUGGESTION"), ["adm", "fin", "mem", "pm", "pmf"]);
  await notifyProjectMembers(p1, "AI_HIGH_PRIORITY", "finance", "/x", { financeOnly: true });
  assert.deepEqual(await who("AI_HIGH_PRIORITY"), ["adm", "fin", "pmf"]);
  await notifyProjectMembers(p1, "AI_BLOCKER", "editors", "/x", { editorsOnly: true, excludeUserId: "pm" });
  assert.deepEqual(await who("AI_BLOCKER"), ["adm"]);
  await notifyProjectMembers(p1, "AI_SCOPE_CHANGE", "finance editors", "/x", { editorsOnly: true, financeOnly: true });
  assert.deepEqual(await who("AI_SCOPE_CHANGE"), ["adm"]);
});
