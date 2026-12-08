import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addUser } from "./helpers/seed";

/** Settings → Members role changes (lib/admins.ts changeRole) on an in-process Postgres. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
before(async () => { db = await installTestDatabase(); });
after(async () => { await db.db.close(); });

const roleOf = async (id: string) => (await db.pool.query(`SELECT role FROM app_user_role WHERE user_id=$1`, [id])).rows[0].role;

test("admins change roles within the rules", async () => {
  const { changeRole } = await import("@/lib/admins");
  const owner = await addUser(db.pool, "own1", "OWNER");
  const admin = await addUser(db.pool, "adm1", "ADMIN");
  const member = await addUser(db.pool, "mem1", "MEMBER");

  // an admin promotes a member to project manager
  assert.deepEqual(await changeRole(admin, member.id, "PROJECT_MANAGER"), { id: member.id, role: "PROJECT_MANAGER", previous: "MEMBER" });
  assert.equal(await roleOf(member.id), "PROJECT_MANAGER");

  // nobody changes their own role
  await assert.rejects(changeRole(admin, admin.id, "MEMBER"), /your own role/);
  // only owners grant or take away Owner
  await assert.rejects(changeRole(admin, member.id, "OWNER"), /Only an owner/);
  await assert.rejects(changeRole(admin, owner.id, "ADMIN"), /Only an owner/);
  await assert.rejects(changeRole(owner, member.id, "SUPERUSER" as never), /Invalid role/);
  await assert.rejects(changeRole(owner, "nobody", "MEMBER"), /not found/);

  // the owner demotes the admin, then a second owner demotes the first
  await changeRole(owner, admin.id, "FINANCE");
  assert.equal(await roleOf(admin.id), "FINANCE");
  const owner2 = await addUser(db.pool, "own2", "OWNER");
  await changeRole(owner2, owner.id, "MEMBER");
  assert.equal(await roleOf(owner.id), "MEMBER");
  // owner2 is now the only active owner/admin: even another owner (e.g. a stale session) cannot demote them
  await assert.rejects(changeRole({ id: "someone-else", role: "OWNER" }, owner2.id, "MEMBER"), /last admin/);
  assert.equal(await roleOf(owner2.id), "OWNER");
});

test("only owners can add a new owner", async () => {
  const { createAdmin } = await import("@/lib/admins");
  await assert.rejects(createAdmin("New Owner", "new-owner@gameplan.example", "OWNER", { role: "ADMIN" }), /Only an owner/);
  await assert.rejects(createAdmin("New Owner", "new-owner@gameplan.example", "OWNER"), /Only an owner/);
  const none = await db.pool.query(`SELECT 1 FROM "user" WHERE email='new-owner@gameplan.example'`);
  assert.equal(none.rowCount, 0);
});
