import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { addDemoTables, installTestDatabase } from "./helpers/pglite-pool";
import { addUser } from "./helpers/seed";

/** Settings → Members role changes (lib/admins.ts changeRole) on an in-process Postgres. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
before(async () => { db = await installTestDatabase(); await addDemoTables(db.db); });
after(async () => { await db.db.close(); });

const roleOf = async (id: string) => (await db.pool.query(`SELECT role FROM app_user_role WHERE user_id=$1`, [id])).rows[0].role;

test("roles follow the ladder: you manage only people below you", async () => {
  const { changeRole } = await import("@/lib/admins");
  const owner = await addUser(db.pool, "own1", "OWNER");
  const admin = await addUser(db.pool, "adm1", "ADMIN");
  const admin2 = await addUser(db.pool, "adm2", "ADMIN");
  const member = await addUser(db.pool, "mem1", "MEMBER");

  // an admin promotes a member to project manager
  assert.deepEqual(await changeRole(admin, member.id, "PROJECT_MANAGER"), { id: member.id, role: "PROJECT_MANAGER", previous: "MEMBER" });
  assert.equal(await roleOf(member.id), "PROJECT_MANAGER");

  // nobody changes their own role
  await assert.rejects(changeRole(admin, admin.id, "MEMBER"), /your own role/);
  // an admin can't raise anyone to admin or owner, and can't touch an owner or another admin
  await assert.rejects(changeRole(admin, member.id, "OWNER"), /Only an owner/);
  await assert.rejects(changeRole(admin, member.id, "ADMIN"), /roles below your own/);
  await assert.rejects(changeRole(admin, owner.id, "ADMIN"), /Only an owner/);
  await assert.rejects(changeRole(admin, admin2.id, "MEMBER"), /below your own/);
  assert.equal(await roleOf(admin2.id), "ADMIN");
  await assert.rejects(changeRole(owner, member.id, "SUPERUSER" as never), /Invalid role/);
  await assert.rejects(changeRole(owner, "nobody", "MEMBER"), /not found/);

  // an owner manages everyone below, including admins, and may make owners
  await changeRole(owner, admin.id, "FINANCE");
  assert.equal(await roleOf(admin.id), "FINANCE");
  await changeRole(owner, admin2.id, "OWNER");
  assert.equal(await roleOf(admin2.id), "OWNER");
  // but not another owner
  await assert.rejects(changeRole({ id: admin2.id, role: "OWNER" }, owner.id, "MEMBER"), /below your own/);
  assert.equal(await roleOf(owner.id), "OWNER");
});

test("removing and resetting follow the same ladder", async () => {
  const { removeAdmin, resetAdminPassword } = await import("@/lib/admins");
  const owner = await addUser(db.pool, "own3", "OWNER");
  const admin = await addUser(db.pool, "adm3", "ADMIN");
  const admin4 = await addUser(db.pool, "adm4", "ADMIN");
  await assert.rejects(removeAdmin(owner.id, admin), /Owners can't be changed or removed/);
  await assert.rejects(removeAdmin(admin4.id, admin), /below your own/);
  await assert.rejects(resetAdminPassword(admin4.id, admin), /below your own/);
  await assert.rejects(removeAdmin(owner.id, { id: "own1", role: "OWNER" }), /Owners can't be changed or removed/);
  assert.equal(await roleOf(owner.id), "OWNER");
  assert.equal(await roleOf(admin4.id), "ADMIN");
});

test("you can add only roles below your own; owners may add owners", async () => {
  const { createAdmin } = await import("@/lib/admins");
  await assert.rejects(createAdmin("New Owner", "new-owner@gameplan.example", "OWNER", { role: "ADMIN" }), /Only an owner/);
  await assert.rejects(createAdmin("New Owner", "new-owner@gameplan.example", "OWNER"), /Only an owner/);
  await assert.rejects(createAdmin("New Admin", "new-admin@gameplan.example", "ADMIN", { role: "ADMIN" }), /below your own/);
  const none = await db.pool.query(`SELECT 1 FROM "user" WHERE email IN ('new-owner@gameplan.example','new-admin@gameplan.example')`);
  assert.equal(none.rowCount, 0);
});

test("the role ladder", async () => {
  const { canAssignRole, canManageRole } = await import("@/lib/roles");
  assert.ok(canManageRole("OWNER", "ADMIN") && !canManageRole("OWNER", "OWNER"));
  assert.ok(canManageRole("ADMIN", "PROJECT_MANAGER") && !canManageRole("ADMIN", "ADMIN") && !canManageRole("ADMIN", "OWNER"));
  assert.ok(!canManageRole("PROJECT_MANAGER", "MEMBER"), "only owners and admins manage staff");
  assert.ok(canAssignRole("OWNER", "OWNER") && canAssignRole("ADMIN", "FINANCE") && !canAssignRole("ADMIN", "ADMIN"));
});
