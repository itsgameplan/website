import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { addThread, shareThread } from "./helpers/seed";
import { installWave3, type World } from "./helpers/wave3";
import { connect, FORM_TABLE, suggestionsOf } from "./helpers/communication";
import { addProject, enableAll } from "./helpers/seed";

/** One test per defect found in Wave 7A (docs/final-review/ISSUE_REGISTER.md). */
let w: World;
before(async () => { w = await installWave3(); enableAll(); await w.db.pool.query(FORM_TABLE); });
after(async () => { await w.close(); });

test("GP-QA-001: a follow-up about money is for people with finance access only", async () => {
  const { pool } = w.db, conn = await connect(pool), id = await addProject(pool, "fu", "Follow", "Acme", [{ id: "pm", canEdit: true }, { id: "dev" }, { id: "fin" }]), sentAt = new Date(Date.now() - 5 * 86_400_000).toISOString();
  for (const [subject, body] of [["Invoice 12", "Could you confirm the $5,000 payment was received?"], ["Logo", "Could you send the logo files?"]]) await shareThread(pool, (await addThread(pool, conn, [{ from: "pat@client.example", subject, body, sentAt }])).threadId, id);
  assert.equal((await (await import("@/lib/intelligence/followups")).scanFollowUps()).created, 2);
  const found = await suggestionsOf(pool, id);
  assert.deepEqual(found.map((s) => [String(s.title).includes("Invoice"), s.restricted_financial]).sort(), [[false, false], [true, true]]);
  const { canViewSuggestion } = await import("@/lib/intelligence/access"), money = found.find((s) => s.restricted_financial) as never;
  assert.deepEqual([await canViewSuggestion(w.who.pm, money), await canViewSuggestion(w.who.dev, money), await canViewSuggestion(w.who.fin, money)], [false, false, true]);
  const told = await w.rows<{ user_id: string; title: string }>(`SELECT user_id,title FROM project_notification WHERE kind='AI_FOLLOW_UP' AND project_id=$1`, [id]);
  assert.deepEqual(told.map((t) => [t.user_id, t.title.includes("Invoice")]).sort(), [["fin", true], ["pm", false]]);
});

test("GP-QA-002: a client's payment message reaches the admins when nobody on the team handles money", async () => {
  const { pool } = w.db, id = await addProject(pool, "pay", "Paid", "Acme", [{ id: "pm", canEdit: true }]), { automate, addClient } = await import("./helpers/communication");
  await automate(pool, id); const client = await addClient(pool, id, "payer@client.example");
  const { rows } = await pool.query(`INSERT INTO project_comment(project_id,body,client_author_id,client_visible) VALUES($1,'The second payment has been transferred.',$2,true) RETURNING id`, [id, client.id]);
  await (await import("@/lib/intelligence/events")).commentSaved(id, String(rows[0].id)); await (await import("@/lib/intelligence/analysis")).analyzeDiscussion(id);
  const told = await w.rows<{ user_id: string; title: string }>(`SELECT user_id,title FROM project_notification WHERE project_id=$1 AND title LIKE '%payment%' ORDER BY user_id`, [id]);
  assert.deepEqual(told.map((t) => t.user_id), ["boss", "owner"]); assert.ok(!told[0].title.includes("second"));
});

test("GP-QA-003: project rights given to a manager do not return after a demotion and a new promotion", async () => {
  const { pool } = w.db, id = await addProject(pool, "role", "Role", "Acme", [{ id: "pm", canEdit: true, finance: true }]), { changeRole } = await import("@/lib/admins");
  const rights = async () => (await w.rows(`SELECT can_edit,can_view_finance FROM project_member WHERE project_id=$1 AND user_id='pm'`, [id]))[0];
  await changeRole({ id: "owner", role: "OWNER" }, "pm", "ADMIN"); await changeRole({ id: "owner", role: "OWNER" }, "pm", "PROJECT_MANAGER");
  assert.deepEqual(await rights(), { can_edit: true, can_view_finance: true }, "between manager roles nothing is lost");
  await changeRole({ id: "owner", role: "OWNER" }, "pm", "MEMBER"); await changeRole({ id: "owner", role: "OWNER" }, "pm", "PROJECT_MANAGER");
  assert.deepEqual(await rights(), { can_edit: false, can_view_finance: false });
});

test("GP-QA-005: the project list says who may edit, so folders are only offered to them", async () => {
  const { pool } = w.db, id = await addProject(pool, "list", "Listed", "Acme", [{ id: "pm", canEdit: false }, { id: "sam", canEdit: true }]);
  const { projects } = await (await import("@/lib/workspace-read")).listProjects({ userId: "pm", admin: false }, new URLSearchParams()), p = projects.find((x) => String(x.id) === id)!;
  assert.deepEqual(p.team.map((m) => [m.id, m.can_edit]).sort(), [["pm", false], ["sam", true]]);
});

test("GP-QA-006: an answer that is not JSON gives a sentence, not a parser error", async () => {
  const { api } = await import("@/components/admin/workspace-shared"), real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response("<html>502</html>", { status: 502 })) as never; await assert.rejects(api("/x"), /did not answer properly/);
    globalThis.fetch = (async () => new Response('{"error":"Authentication required."}', { status: 401 })) as never; await assert.rejects(api("/x"), /signed out/);
    globalThis.fetch = (async () => new Response('{"error":"Title is required."}', { status: 400 })) as never; await assert.rejects(api("/x"), /Title is required/);
  } finally { globalThis.fetch = real; }
  assert.ok(readFileSync("components/admin/notification-bell.tsx", "utf8").includes("through: through.current"), "GP-QA-007: the bell marks only what it showed");
});
