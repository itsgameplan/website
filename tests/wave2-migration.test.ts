import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { BASE_AUTH_SCHEMA, createTestPool } from "./helpers/pglite-pool";
import * as old from "./fixtures/pre-wave2-schema";
import { ROLE_SCHEMA } from "@/lib/roles-schema";
import { PROJECT_SCHEMA } from "@/lib/projects-schema";
import { COLLABORATION_SCHEMA } from "@/lib/collaboration-schema";
import { FINANCE_SCHEMA } from "@/lib/finance-schema";
import { DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA } from "@/lib/demos-schema";

/** Wave 2: upgrading a database that already holds data, in the order scripts/db-migrate.ts uses, more than once. */
let t: Awaited<ReturnType<typeof createTestPool>>;
before(async () => { t = await createTestPool(); });
after(async () => { await t.db.close(); });

const q = async (sql: string, params: unknown[] = []) => (await t.pool.query(sql, params)).rows;
const migrate = async () => { for (const sql of [ROLE_SCHEMA, PROJECT_SCHEMA, COLLABORATION_SCHEMA, FINANCE_SCHEMA, DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA]) await t.db.exec(sql); };
const refused = (e: unknown) => (e as { code?: string }).code === "23514";
const STATUSES = ["PLANNED", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"];

test("11 an old database upgrades in place, twice, without losing or guessing anything", async () => {
  for (const sql of [BASE_AUTH_SCHEMA, old.ROLE_SCHEMA, old.PROJECT_SCHEMA, old.COLLABORATION_SCHEMA, old.FINANCE_SCHEMA, old.DEMOS_SCHEMA, old.PROJECT_DEMO_SCHEMA]) await t.db.exec(sql);
  for (const [id, role] of [["boss", "ADMIN"], ["pm1", "PROJECT_MANAGER"], ["pm2", "PROJECT_MANAGER"], ["left", "PROJECT_MANAGER"], ["dev", "MEMBER"]]) {
    await q(`INSERT INTO "user"(id,name,email) VALUES($1,$2,$3)`, [id, id, `${id}@gameplan.example`]);
    await q(`INSERT INTO app_user_role(user_id,role,disabled_at) VALUES($1,$2,$3)`, [id, role, id === "left" ? "2026-01-01" : null]);
  }
  await assert.rejects(q(`UPDATE app_user_role SET role='SALES' WHERE user_id='dev'`), refused, "the fixture really is the old schema");
  const addProject = async (slug: string, status: string) => String((await q(`INSERT INTO project(slug,title,client_name,status) VALUES($1,$2,'Acme',$3) RETURNING id`, [slug, slug, status]))[0].id);
  for (const s of STATUSES) await addProject(`s-${s.toLowerCase().replace("_", "-")}`, s);
  await assert.rejects(q(`UPDATE project SET status='REVIEW'`), refused);
  // who manages it is clear only for the first two
  const teams: Record<string, [string, boolean][]> = {
    one: [["pm1", true], ["dev", true], ["boss", true]], "one-of-two": [["pm1", true], ["pm2", false]],
    two: [["pm1", true], ["pm2", true]], "no-edit": [["pm1", false]], "admin-only": [["boss", true]], disabled: [["left", true]], nobody: [],
  };
  const ids: Record<string, string> = {};
  for (const [slug, members] of Object.entries(teams)) {
    ids[slug] = await addProject(slug, "ACTIVE");
    for (const [user, edit] of members) await q(`INSERT INTO project_member(project_id,user_id,can_edit) VALUES($1,$2,$3)`, [ids[slug], user, edit]);
  }
  await q(`INSERT INTO project_task(project_id,title) VALUES($1,'T')`, [ids.one]);
  await q(`INSERT INTO project_document(project_id,original_name,content_type,byte_size,object_key) VALUES($1,'d.pdf','application/pdf',1,'k')`, [ids.one]);
  await q(`INSERT INTO project_contract(project_id,value_minor,currency,collected_minor,monthly_minor,signed_at) VALUES($1,1000,'EGP',400,50,'2026-01-01')`, [ids.one]);
  await q(`INSERT INTO project_collection_event(project_id,currency,delta_minor) VALUES($1,'EGP',400)`, [ids.one]);
  const [{ id: demo }] = await q(`INSERT INTO demo(title,url) VALUES('Old demo','https://d.example.com') RETURNING id`);
  await q(`INSERT INTO demo_guest(demo_id,name,email,password_hash,starts_at,ends_at) VALUES($1,'G','g@guest.example','x:y','2026-01-01','2027-01-01')`, [demo]);
  await q(`INSERT INTO project_demo_link(project_id,demo_id) VALUES($1,$2)`, [ids.one, demo]);

  const TABLES = ["user", "app_user_role", "project", "project_member", "project_task", "project_document", "project_contract", "project_collection_event", "demo", "demo_guest", "project_demo_link"];
  const NEW = new Set(["service_status", "manager_id", "finance_only", "document_id", "signature_date", "owner_id"]);
  const dump = async (withNew: boolean) => Object.fromEntries(await Promise.all(TABLES.map(async (table) => [table,
    (await q(`SELECT * FROM "${table}" ORDER BY 1,2`)).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => withNew || !NEW.has(k))))])));
  const before = await dump(false);

  await migrate();
  assert.deepEqual(await dump(false), before, "every old row and value is still there");
  const managers = async () => Object.fromEntries((await q(`SELECT slug,manager_id FROM project WHERE slug NOT LIKE 's-%'`)).map((r) => [r.slug, r.manager_id]));
  assert.deepEqual(await managers(), { one: "pm1", "one-of-two": "pm1", two: null, "no-edit": null, "admin-only": null, disabled: null, nobody: null });
  assert.deepEqual(await q(`SELECT DISTINCT service_status FROM project`), [{ service_status: "NONE" }]);
  assert.deepEqual(await q(`SELECT finance_only FROM project_document`), [{ finance_only: false }]);
  assert.deepEqual(await q(`SELECT document_id,signature_date FROM project_contract`), [{ document_id: null, signature_date: null }]);
  assert.deepEqual(await q(`SELECT owner_id FROM demo`), [{ owner_id: null }]);

  const first = await dump(true);
  await migrate();
  assert.deepEqual(await dump(true), first, "a second run changes nothing");
  await q(`UPDATE project SET manager_id=NULL WHERE slug='one'`);
  await migrate();
  assert.equal((await managers()).one, null, "a manager cleared by hand is not put back");

  await q(`UPDATE project SET status='REVIEW' WHERE slug='one'`);
  await q(`UPDATE app_user_role SET role='SALES' WHERE user_id='dev'`);
  await migrate(); // and still runs with the new values in use
  assert.deepEqual(await q(`SELECT p.status,r.role FROM project p, app_user_role r WHERE p.slug='one' AND r.user_id='dev'`), [{ status: "REVIEW", role: "SALES" }]);
  await assert.rejects(q(`UPDATE project SET status='DONE' WHERE slug='one'`), refused);
  await assert.rejects(q(`UPDATE app_user_role SET role='GUEST' WHERE user_id='dev'`), refused);
  await assert.rejects(q(`UPDATE project SET service_status='PAUSED' WHERE slug='one'`), refused);
  assert.equal((await q(`SELECT count(*)::int AS n FROM pg_constraint WHERE conname IN ('project_status_check','app_user_role_role_check')`))[0].n, 2);
});
