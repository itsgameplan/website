import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addConnection, addProject, addUser, enableAll } from "./helpers/seed";

/** Project client contacts, their automatic approval for members' Gmail import, and project team grants. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let contacts: typeof import("@/lib/contacts");
before(async () => { enableAll(); db = await installTestDatabase(); contacts = await import("@/lib/contacts"); });
after(async () => { await db.db.close(); });

test("a project keeps any number of client contacts, editable and deletable", async () => {
  await addUser(db.pool, "pm1", "PROJECT_MANAGER");
  const project = await addProject(db.pool, "acme-site", "Acme site", "Acme", [{ id: "pm1", canEdit: true }]);
  await contacts.addContact(project, "pm1", { name: "Dana Client", email: "Dana@Client.example", phone: "+20 100 000 0000", title: "Marketing lead" });
  await contacts.addContact(project, "pm1", { name: "Sam Client", email: "sam@client.example" });
  let list = await contacts.listContacts(project);
  assert.deepEqual(list.map((c) => [c.name, c.email, c.phone, c.title]), [
    ["Dana Client", "dana@client.example", "+20 100 000 0000", "Marketing lead"],
    ["Sam Client", "sam@client.example", "", ""],
  ]);

  await assert.rejects(contacts.addContact(project, "pm1", { name: "Again", email: "dana@client.example" }), /already a contact/);
  await assert.rejects(contacts.addContact(project, "pm1", { name: "", email: "x@client.example" }), /name is required/);
  await assert.rejects(contacts.addContact(project, "pm1", { name: "Bad", email: "not-an-email" }), /valid email/);

  await contacts.updateContact(project, list[1].id, "pm1", { name: "Sam Client", email: "samuel@client.example", title: "CEO" });
  await assert.rejects(contacts.updateContact(project, list[1].id, "pm1", { name: "Sam", email: "dana@client.example" }), /already a contact/);
  await contacts.deleteContact(project, list[0].id, "pm1");
  list = await contacts.listContacts(project);
  assert.deepEqual(list.map((c) => [c.name, c.email, c.title]), [["Sam Client", "samuel@client.example", "CEO"]]);
  await assert.rejects(contacts.deleteContact(project, list[0].id + "9", "pm1"), /not found/);

  const log = await db.pool.query(`SELECT action FROM project_activity WHERE project_id=$1 ORDER BY id`, [project]);
  assert.deepEqual(log.rows.map((r) => r.action), ["contact.added", "contact.added", "contact.updated", "contact.removed"]);
});

test("contact emails are approved for every member's Gmail import, only while they're on the project", async () => {
  const { effectivePreferences } = await import("@/lib/intelligence/sync");
  await addUser(db.pool, "mem1", "MEMBER");
  await addUser(db.pool, "out1", "MEMBER");
  const project = await addProject(db.pool, "beta-app", "Beta app", "Beta", [{ id: "mem1" }]);
  await contacts.addContact(project, "pm1", { name: "Lee Beta", email: "lee@beta.example" });
  const mine = await addConnection(db.pool, "mem1");
  const theirs = await addConnection(db.pool, "out1");

  assert.ok((await effectivePreferences(mine)).approvedAddresses.includes("lee@beta.example"));
  assert.ok(!(await effectivePreferences(theirs)).approvedAddresses.includes("lee@beta.example"), "not on the project");
  // the saved list itself is untouched
  assert.deepEqual((await db.pool.query(`SELECT approved_addresses FROM email_sync_preference WHERE connection_id=$1`, [mine])).rows[0].approved_addresses, []);

  await db.pool.query(`DELETE FROM project_member WHERE project_id=$1 AND user_id='mem1'`, [project]);
  assert.ok(!(await effectivePreferences(mine)).approvedAddresses.includes("lee@beta.example"), "left the project");
  await db.pool.query(`INSERT INTO project_member(project_id,user_id) VALUES($1,'mem1')`, [project]);
  await db.pool.query(`UPDATE project SET archived=true WHERE id=$1`, [project]);
  assert.ok(!(await effectivePreferences(mine)).approvedAddresses.includes("lee@beta.example"), "archived project");
});

test("owners, admins and finance can join a project team even with the grants ticked", async () => {
  const { setProjectMember } = await import("@/lib/projects");
  await addUser(db.pool, "own1", "OWNER");
  await addUser(db.pool, "fin1", "FINANCE");
  await addUser(db.pool, "pm2", "PROJECT_MANAGER");
  const project = await addProject(db.pool, "gamma", "Gamma", "Gamma", []);
  for (const userId of ["own1", "fin1", "pm2"]) await setProjectMember(project, { userId, canEdit: true, canViewFinance: true }, "own1", "OWNER");
  const rows = (await db.pool.query(`SELECT user_id, can_edit, can_view_finance FROM project_member WHERE project_id=$1 ORDER BY user_id`, [project])).rows;
  assert.deepEqual(rows.map((r) => [r.user_id, r.can_edit, r.can_view_finance]), [
    ["fin1", false, false], ["own1", false, false], ["pm2", true, true],
  ]);
});
