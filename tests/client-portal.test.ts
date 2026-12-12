import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addMilestone, addProject, addTaskRow, addUser, enableAll } from "./helpers/seed";

/** Client portal: access per contact, sign-in sessions, and what a client can (and can't) see. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let portal: typeof import("@/lib/client-portal");
let contacts: typeof import("@/lib/contacts");
before(async () => {
  enableAll();
  db = await installTestDatabase();
  const { DEMOS_SCHEMA } = await import("@/lib/demos-schema");
  await db.db.exec(DEMOS_SCHEMA);
  portal = await import("@/lib/client-portal");
  contacts = await import("@/lib/contacts");
});
after(async () => { await db.db.close(); });

async function contactId(project: string, email: string) {
  return (await contacts.listContacts(project)).find((c) => c.email === email)!.id;
}

test("giving a contact access creates a login; signing in opens a session that sign-out ends", async () => {
  await addUser(db.pool, "pm", "PROJECT_MANAGER");
  const project = await addProject(db.pool, "nile", "Nile site", "Nile", [{ id: "pm", canEdit: true }]);
  await contacts.addContact(project, "pm", { name: "Dana Client", email: "dana@nile.example" });
  const granted = await portal.grantPortalAccess(project, await contactId(project, "dana@nile.example"), "pm");
  assert.ok(granted.password && granted.password.length >= 12);
  assert.equal((await portal.listPortalAccess(project)).length, 1);

  assert.equal((await portal.clientLogin("dana@nile.example", "wrong")).kind, "invalid");
  assert.equal((await portal.clientLogin("nobody@nile.example", granted.password!)).kind, "invalid");
  const login = await portal.clientLogin("DANA@nile.example", granted.password!);
  assert.equal(login.kind, "client");
  const token = login.kind === "client" ? login.token : "";
  const me = await portal.sessionClient(token);
  assert.equal(me?.email, "dana@nile.example");
  assert.ok((await portal.listPortalAccess(project))[0].lastLoginAt);

  // the database keeps only a hash of the session token
  const stored = await db.pool.query(`SELECT token_hash FROM client_session`);
  assert.ok(stored.rows.every((r) => r.token_hash !== token));

  await portal.endSession(token);
  assert.equal(await portal.sessionClient(token), null);
  assert.equal(await portal.sessionClient("made-up"), null);
});

test("a client sees only their own projects, and only progress, discussion and non-finance activity", async () => {
  await addUser(db.pool, "pm2", "PROJECT_MANAGER");
  const mine = await addProject(db.pool, "delta", "Delta app", "Delta", [{ id: "pm2", canEdit: true }]);
  const other = await addProject(db.pool, "other", "Other client", "Other", [{ id: "pm2", canEdit: true }]);
  await db.pool.query(`UPDATE project SET staging_url='https://staging.delta.example', production_url=NULL WHERE id=$1`, [mine]);
  const ms = await addMilestone(db.pool, mine, "Design", "2027-01-15");
  await addTaskRow(db.pool, mine, "Wireframes", { status: "DONE" });
  await addTaskRow(db.pool, mine, "Mockups", { status: "IN_PROGRESS" });
  await db.pool.query(`UPDATE project_task SET milestone_id=$1 WHERE project_id=$2`, [ms, mine]);
  await db.pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,'pm2','finance.payment_recorded','{"amount":5000}'),($1,'pm2','task.created','{"title":"Wireframes"}'),($1,'pm2','member.assigned','{}')`, [mine]);

  await contacts.addContact(mine, "pm2", { name: "Omar Delta", email: "omar@delta.example" });
  const { password } = await portal.grantPortalAccess(mine, await contactId(mine, "omar@delta.example"), "pm2");
  const login = await portal.clientLogin("omar@delta.example", password!);
  const me = (await portal.sessionClient(login.kind === "client" ? login.token : ""))!;

  const home = await portal.clientHome(me);
  assert.deepEqual(home.projects.map((p) => p.title), ["Delta app"]);
  assert.equal(home.projects[0].progress, 50);
  assert.equal(home.projects[0].staging_url, "https://staging.delta.example");
  assert.equal(home.projects[0].next_milestone?.title, "Design");

  await assert.rejects(portal.clientProject(me, other), /not found/);
  await assert.rejects(portal.addClientComment(me, other, "hi"), /not found/);

  const view = await portal.clientProject(me, mine);
  assert.deepEqual(view.milestones.map((m) => [m.title, m.tasks, m.done]), [["Design", 2, 1]]);
  const actions = view.activity.map((a) => a.action);
  assert.ok(actions.includes("task.created"));
  assert.ok(!actions.some((a) => a.startsWith("finance.") || a.startsWith("member.") || a.startsWith("contact.") || a.startsWith("client.")));
  assert.ok(!JSON.stringify(view).includes("5000"));

  // a client message reaches the team: it shows in the staff discussion as from the client, and members are notified
  await portal.addClientComment(me, mine, "Looks great, one question on the menu.");
  const { listComments } = await import("@/lib/collaboration");
  const staff = await listComments(mine);
  const last = staff[staff.length - 1] as unknown as { author_name: string; from_client: boolean; body: string };
  assert.equal(last.author_name, "Omar Delta");
  assert.equal(last.from_client, true);
  const notes = await db.pool.query(`SELECT user_id FROM project_notification WHERE kind='CLIENT_COMMENT'`);
  assert.deepEqual(notes.rows.map((r) => r.user_id), ["pm2"]);
  const back = await portal.clientProject(me, mine);
  assert.equal(back.comments.at(-1)?.mine, true);
  await assert.rejects(portal.addClientComment(me, mine, "   "), /1–5000/);
});

test("a new password signs the client out; removing their last project disables the login", async () => {
  await addUser(db.pool, "pm3", "PROJECT_MANAGER");
  const a = await addProject(db.pool, "alpha", "Alpha", "Kemet", [{ id: "pm3", canEdit: true }]);
  const b = await addProject(db.pool, "beta", "Beta", "Kemet", [{ id: "pm3", canEdit: true }]);
  await contacts.addContact(a, "pm3", { name: "Lina", email: "lina@kemet.example" });
  await contacts.addContact(b, "pm3", { name: "Lina", email: "lina@kemet.example" });
  const first = await portal.grantPortalAccess(a, await contactId(a, "lina@kemet.example"), "pm3");
  const second = await portal.grantPortalAccess(b, await contactId(b, "lina@kemet.example"), "pm3");
  assert.equal(second.password, null, "an existing login keeps its password");
  assert.equal(first.clientId, second.clientId);

  const login = await portal.clientLogin("lina@kemet.example", first.password!);
  const token = login.kind === "client" ? login.token : "";
  const reset = await portal.resetPortalPassword(a, first.clientId);
  assert.equal(await portal.sessionClient(token), null);
  assert.equal((await portal.clientLogin("lina@kemet.example", first.password!)).kind, "invalid");
  const again = await portal.clientLogin("lina@kemet.example", reset.password);
  const me = (await portal.sessionClient(again.kind === "client" ? again.token : ""))!;
  assert.equal((await portal.clientHome(me)).projects.length, 2);

  await portal.revokePortalAccess(a, first.clientId, "pm3");
  assert.equal((await portal.clientHome(me)).projects.length, 1);
  assert.ok(await portal.sessionClient(again.kind === "client" ? again.token : ""), "still signed in while a project remains");
  await portal.revokePortalAccess(b, first.clientId, "pm3");
  assert.equal(await portal.sessionClient(again.kind === "client" ? again.token : ""), null);
  assert.equal((await portal.clientLogin("lina@kemet.example", reset.password)).kind, "invalid");

  // giving access again re-enables the account with a fresh password
  const back = await portal.grantPortalAccess(a, await contactId(a, "lina@kemet.example"), "pm3");
  assert.ok(back.password);
  assert.equal((await portal.clientLogin("lina@kemet.example", back.password!)).kind, "client");
});

test("demos opened for the client's email show on their dashboard while the window is open", async () => {
  await addUser(db.pool, "pm4", "PROJECT_MANAGER");
  const p = await addProject(db.pool, "gamma", "Gamma", "Sphinx", [{ id: "pm4", canEdit: true }]);
  await contacts.addContact(p, "pm4", { name: "Mo", email: "mo@sphinx.example" });
  const { password } = await portal.grantPortalAccess(p, await contactId(p, "mo@sphinx.example"), "pm4");
  const d = (await db.pool.query(`INSERT INTO demo(title,url) VALUES('Sphinx prototype','https://demo.example/sphinx') RETURNING id`)).rows[0].id;
  const d2 = (await db.pool.query(`INSERT INTO demo(title,url) VALUES('Old demo','https://demo.example/old') RETURNING id`)).rows[0].id;
  await db.pool.query(`INSERT INTO demo_guest(demo_id,name,email,password_hash,starts_at,ends_at) VALUES
    ($1,'Mo','MO@sphinx.example','x',now()-interval '1 day',now()+interval '7 days'),
    ($2,'Mo','mo@sphinx.example','x',now()-interval '9 days',now()-interval '1 day')`, [d, d2]);
  const login = await portal.clientLogin("mo@sphinx.example", password!);
  const me = (await portal.sessionClient(login.kind === "client" ? login.token : ""))!;
  assert.deepEqual((await portal.clientHome(me)).demos.map((x) => x.title), ["Sphinx prototype"]);
});
