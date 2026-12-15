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
  const staff = (await listComments(mine, { userId: "pm2", canModerate: true })).comments;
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
  const reset = await portal.resetPortalPassword(a, first.clientId, { id: "pm3", role: "PROJECT_MANAGER" });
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

async function signedIn(project: string, actor: string, name: string, email: string) {
  await contacts.addContact(project, actor, { name, email });
  const granted = await portal.grantPortalAccess(project, await contactId(project, email), actor);
  const login = await portal.clientLogin(email, granted.password!);
  return { me: (await portal.sessionClient(login.kind === "client" ? login.token : ""))!, granted, token: login.kind === "client" ? login.token : "" };
}

test("a client reads the newest messages first and pages back to the start without gaps; hidden comments never appear", async () => {
  await addUser(db.pool, "pm5", "PROJECT_MANAGER");
  const project = await addProject(db.pool, "epsilon", "Epsilon", "Eps", [{ id: "pm5", canEdit: true }]);
  const { me } = await signedIn(project, "pm5", "Eva", "eva@eps.example");
  await db.pool.query(`INSERT INTO project_comment(project_id,author_id,body,created_at)
    SELECT $1,'pm5','m'||g,TIMESTAMPTZ '2026-03-01 09:00:00+00' + ((g/7) * interval '1 microsecond') FROM generate_series(1,515) g`, [project]);
  const { addComment } = await import("@/lib/collaboration");
  await addComment(project, "pm5", "[Note · from email, approved by Pat]\nThe client's lawyer said the budget is 40k.\nSource: \"Re: contract\" (AI suggestion #7)", []);
  await addComment(project, "pm5", "Internal only, please", [], undefined, [], { clientVisible: false });

  const first = await portal.clientProject(me, project);
  assert.equal(first.comments.length, 50);
  assert.equal(first.comments.at(-1)!.body, "m515", "the newest visible message is shown (the old query stopped at the oldest 500)");
  assert.ok(first.commentsHasMore);
  const seen = first.comments.map((c) => c.body);
  let cursor = first.commentsCursor;
  while (cursor) {
    const page = await portal.clientComments(me, project, { before: cursor });
    seen.unshift(...page.comments.map((c) => c.body));
    cursor = page.hasMore ? page.nextCursor : null;
  }
  assert.equal(seen.length, 515);
  assert.equal(new Set(seen).size, 515);
  assert.deepEqual(seen.slice(0, 2), ["m1", "m2"]);
  const everything = JSON.stringify([first, seen]);
  assert.ok(!everything.includes("lawyer") && !everything.includes("AI suggestion") && !everything.includes("Internal only"));
  // not even the fact that a hidden comment was written shows in the activity feed
  const dbActivity = (await db.pool.query(`SELECT count(*)::int AS n FROM project_activity WHERE project_id=$1 AND action='COMMENT_ADDED'`, [project])).rows[0].n;
  assert.equal(dbActivity, 2);
  assert.equal(first.activity.filter((a) => a.action === "COMMENT_ADDED").length, 0);

  await assert.rejects(portal.clientComments(me, project, { before: "garbage" }), /Invalid page cursor/);
  const other = await addProject(db.pool, "zeta", "Zeta", "Z", [{ id: "pm5", canEdit: true }]);
  await assert.rejects(portal.clientComments(me, other), /not found/);
});

test("older email-note comments are hidden by the schema backfill, and activity titles of tasks stay private", async () => {
  await addUser(db.pool, "pm6", "PROJECT_MANAGER");
  const project = await addProject(db.pool, "eta", "Eta", "Eta", [{ id: "pm6", canEdit: true }]);
  const { me } = await signedIn(project, "pm6", "Ed", "ed@eta.example");
  await db.pool.query(`INSERT INTO project_comment(project_id,author_id,body) VALUES($1,'pm6','[Risk · from email, approved by Sam]
secret risk'),($1,'pm6','Plain update')`, [project]);
  const { COLLABORATION_SCHEMA } = await import("@/lib/collaboration-schema");
  await db.db.exec(COLLABORATION_SCHEMA); // the migration is safe to run again, and hides the notes written before it existed
  await db.pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,'pm6','task.created','{"title":"Chase the lawyer about the invoice"}'),($1,'pm6','milestone.created','{"title":"Launch"}')`, [project]);
  const view = await portal.clientProject(me, project);
  assert.deepEqual(view.comments.map((c) => c.body), ["Plain update"]);
  const json = JSON.stringify(view);
  assert.ok(!json.includes("secret risk") && !json.includes("lawyer") && !json.includes("invoice"));
  assert.ok(view.activity.some((a) => a.action === "milestone.created" && a.detail === "Launch"));
});

test("milestone progress is weight-based like the project's, with counts as secondary text; next milestone skips finished ones", async () => {
  await addUser(db.pool, "pm7", "PROJECT_MANAGER");
  const project = await addProject(db.pool, "theta", "Theta", "Th", [{ id: "pm7", canEdit: true }]);
  const m1 = await addMilestone(db.pool, project, "Design", "2027-01-10");
  const m2 = await addMilestone(db.pool, project, "Build", "2027-02-10");
  const m3 = await addMilestone(db.pool, project, "Empty", null);
  const big = await addTaskRow(db.pool, project, "Big", { status: "DONE" });
  const small = await addTaskRow(db.pool, project, "Small", { status: "TODO" });
  await db.pool.query(`UPDATE project_task SET weight=9, milestone_id=$2 WHERE id=$1`, [big, m1]);
  await db.pool.query(`UPDATE project_task SET weight=1, milestone_id=$2 WHERE id=$1`, [small, m1]);
  const { me } = await signedIn(project, "pm7", "Tia", "tia@th.example");
  let view = await portal.clientProject(me, project);
  const byTitle = Object.fromEntries(view.milestones.map((m) => [m.title, m]));
  assert.equal(byTitle.Design.progress, 90, "weight 9 of 10, not 1 of 2 tasks (50%)");
  assert.equal(byTitle.Design.done, 1);
  assert.equal(byTitle.Design.tasks, 2);
  assert.equal(byTitle.Build.progress, null, "no tasks, no progress figure");
  assert.equal(view.project.progress, 90);
  assert.equal(view.project.next_milestone?.title, "Design");

  await db.pool.query(`UPDATE project_task SET status='DONE' WHERE id=$1`, [small]);
  view = await portal.clientProject(me, project);
  assert.equal(view.project.next_milestone?.title, "Build", "a finished milestone is not next; one with no tasks yet still is");
  await db.pool.query(`UPDATE project SET status='COMPLETED' WHERE id=$1`, [project]);
  assert.equal((await portal.clientProject(me, project)).project.next_milestone, null);
  void m2; void m3;
});

test("revoking access ends every session; concurrent grants make one account; a deleted or re-addressed contact loses access", async () => {
  await addUser(db.pool, "pm8", "PROJECT_MANAGER");
  const project = await addProject(db.pool, "iota", "Iota", "Io", [{ id: "pm8", canEdit: true }]);
  await contacts.addContact(project, "pm8", { name: "Ivy", email: "ivy@io.example" });
  const id = await contactId(project, "ivy@io.example");
  const [a, b] = await Promise.all([portal.grantPortalAccess(project, id, "pm8"), portal.grantPortalAccess(project, id, "pm8")]);
  assert.equal(a.clientId, b.clientId);
  assert.equal((await db.pool.query(`SELECT 1 FROM client_account WHERE lower(email)='ivy@io.example'`)).rowCount, 1);
  assert.equal([a, b].filter((g) => g.password).length, 1, "only the creating grant shows a password");
  const password = (a.password ?? b.password)!;
  const s1 = await portal.clientLogin("ivy@io.example", password);
  const s2 = await portal.clientLogin("ivy@io.example", password);
  assert.ok(s1.kind === "client" && s2.kind === "client");
  await Promise.all([portal.revokePortalAccess(project, a.clientId, "pm8"), portal.revokePortalAccess(project, a.clientId, "pm8").catch(() => {})]);
  assert.equal(await portal.sessionClient(s1.kind === "client" ? s1.token : ""), null);
  assert.equal(await portal.sessionClient(s2.kind === "client" ? s2.token : ""), null);
  assert.equal((await db.pool.query(`SELECT 1 FROM client_session WHERE client_id=$1`, [a.clientId])).rowCount, 0);
  await assert.rejects(portal.resetPortalPassword(project, a.clientId, { id: "admin", role: "ADMIN" }), /not found/);

  // deleting the contact ends the access it gave
  const again = await portal.grantPortalAccess(project, id, "pm8");
  const login = await portal.clientLogin("ivy@io.example", again.password!);
  await contacts.deleteContact(project, id, "pm8");
  assert.equal(await portal.sessionClient(login.kind === "client" ? login.token : ""), null);
  assert.equal((await portal.listPortalAccess(project)).length, 0);

  // so does pointing the contact at a different email
  await contacts.addContact(project, "pm8", { name: "Jo", email: "jo@io.example" });
  const jo = await contactId(project, "jo@io.example");
  await portal.grantPortalAccess(project, jo, "pm8");
  await contacts.updateContact(project, jo, "pm8", { name: "Jo", email: "jo@io.example", title: "CTO" });
  assert.equal((await portal.listPortalAccess(project)).length, 1, "editing other details keeps access");
  await contacts.updateContact(project, jo, "pm8", { name: "Jo", email: "someone-else@io.example" });
  assert.equal((await portal.listPortalAccess(project)).length, 0);

  // a session can't be opened for an account that is switched off while the password is being checked
  const keep = await portal.grantPortalAccess(project, await contactId(project, "someone-else@io.example"), "pm8");
  await db.pool.query(`UPDATE client_account SET disabled_at=now() WHERE id=$1`, [keep.clientId]);
  assert.equal((await portal.clientLogin("someone-else@io.example", keep.password ?? "x")).kind, "invalid");
});

test("a manager can't take over a client's login by adding them to a project of their own", async () => {
  await addUser(db.pool, "pmv", "PROJECT_MANAGER"); await addUser(db.pool, "pme", "PROJECT_MANAGER"); await addUser(db.pool, "boss", "ADMIN");
  const victim = await addProject(db.pool, "takeover-a", "Victim", "Nile", [{ id: "pmv", canEdit: true }, { id: "pme", canEdit: false }]);
  const own = await addProject(db.pool, "takeover-b", "Own", "Nile", [{ id: "pme", canEdit: true }]);
  await contacts.addContact(victim, "pmv", { name: "Nour", email: "nour@nile.example" });
  await contacts.addContact(own, "pme", { name: "Nour", email: "nour@nile.example" });
  const first = await portal.grantPortalAccess(victim, await contactId(victim, "nour@nile.example"), "pmv");
  await portal.grantPortalAccess(own, await contactId(own, "nour@nile.example"), "pme");
  for (const id of ["pme", "pmv"]) await assert.rejects(portal.resetPortalPassword(id === "pme" ? own : victim, first.clientId, { id, role: "PROJECT_MANAGER" }), /owner or admin/);
  assert.equal((await portal.clientLogin("nour@nile.example", first.password!)).kind, "client", "the client's password still works");
  const reset = await portal.resetPortalPassword(own, first.clientId, { id: "boss", role: "ADMIN" });
  assert.equal((await portal.clientLogin("nour@nile.example", reset.password)).kind, "client");
});
