import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { addDemoTables, installTestDatabase } from "./helpers/pglite-pool";
import { addProject, addUser, enableAll } from "./helpers/seed";

/** Changing names: your own (staff and portal), and a member's details by someone above them. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
before(async () => { enableAll(); db = await installTestDatabase(); await addDemoTables(db.db); });
after(async () => { await db.db.close(); });
const user = async (id: string) => (await db.pool.query(`SELECT name, email FROM "user" WHERE id=$1`, [id])).rows[0];

test("a name is one clean line of 1 to 120 characters", async () => {
  const { personName } = await import("@/lib/person-name");
  assert.equal(personName("  Mina \n  Adel‮ "), "Mina Adel");
  for (const bad of ["", "   ", "\u0000", "x".repeat(121), 5, null, undefined]) assert.equal(personName(bad), null);
});

test("staff change their own name", async () => {
  const { renameSelf } = await import("@/lib/admins");
  await addUser(db.pool, "self", "MEMBER");
  assert.equal(await renameSelf("self", " New  Name "), "New Name");
  assert.equal((await user("self")).name, "New Name");
  await assert.rejects(renameSelf("self", " "), /Enter a name/);
});

test("admins change name and email of people below them only", async () => {
  const { updateMember } = await import("@/lib/admins");
  const owner = await addUser(db.pool, "own", "OWNER"), admin = await addUser(db.pool, "adm", "ADMIN"), other = await addUser(db.pool, "adm2", "ADMIN");
  const pm = await addUser(db.pool, "pm", "PROJECT_MANAGER"), member = await addUser(db.pool, "mem", "MEMBER");
  assert.deepEqual(await updateMember(admin, member.id, { name: "Mona", email: " Mona@Gameplan.example " }), { id: "mem", name: "Mona", email: "mona@gameplan.example" });
  await updateMember(owner, admin.id, { name: "Ada", email: "ada@gameplan.example" });
  assert.equal((await user("adm")).name, "Ada");
  const details = { name: "X", email: "x@gameplan.example" };
  await assert.rejects(updateMember(admin, other.id, details), /below your own/);
  await assert.rejects(updateMember(admin, owner.id, details), /Owners can't/);
  await assert.rejects(updateMember(pm, member.id, details), /below your own/);
  await assert.rejects(updateMember(admin, admin.id, details), /your own account/);
  await assert.rejects(updateMember(admin, member.id, { name: "X", email: "ADA@gameplan.example" }), /already uses/);
  await assert.rejects(updateMember(admin, member.id, { name: "X", email: "nope" }), /valid email/);
  assert.equal((await user("mem")).name, "Mona");
});

test("someone in the client portal changes only their own name, and only while signed in", async () => {
  const portal = await import("@/lib/client-portal"), contacts = await import("@/lib/contacts");
  await addUser(db.pool, "boss", "ADMIN");
  const project = await addProject(db.pool, "nile", "Nile", "Nile", []);
  const open = async (name: string, email: string) => {
    await contacts.addContact(project, "boss", { name, email });
    const id = (await contacts.listContacts(project)).find((c) => c.email === email)!.id;
    const login = await portal.clientLogin(email, (await portal.grantPortalAccess(project, id, "boss")).password!);
    return login.kind === "client" ? login.token : "";
  };
  const dana = await open("Dana", "dana@nile.example"), omar = await open("Omar", "omar@nile.example");
  assert.equal(await portal.renameViewer(dana, "Dana Aziz"), true);
  assert.equal((await portal.sessionViewer(dana))?.name, "Dana Aziz");
  assert.equal((await portal.sessionViewer(omar))?.name, "Omar");
  assert.equal(await portal.renameViewer("made-up", "X"), false);
  assert.equal(await portal.renameViewer(null, "X"), false);

  const demo = (await db.pool.query(`INSERT INTO demo(title,url) VALUES('D','https://d.example') RETURNING id`)).rows[0].id;
  for (const who of ["gina", "hana"]) {
    await db.pool.query(`INSERT INTO demo_guest(demo_id,name,email,password_hash,starts_at,ends_at) VALUES($1,$2,$3,'h',now()-interval '1 day',now()+interval '1 day')`, [demo, who, `${who}@x.example`]);
    await db.pool.query(`INSERT INTO demo_guest_session(token_hash,guest_id,credential,expires_at) SELECT encode(sha256(convert_to($1,'UTF8')),'hex'), id, encode(sha256(convert_to('h','UTF8')),'hex'), now()+interval '1 hour' FROM demo_guest WHERE name=$1`, [who]);
  }
  assert.equal(await portal.renameViewer("gina", "Gina Guest"), true);
  assert.equal((await portal.sessionViewer("gina"))?.name, "Gina Guest");
  assert.equal((await portal.sessionViewer("hana"))?.name, "hana");
});
