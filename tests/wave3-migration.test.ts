import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { BASE_AUTH_SCHEMA, createTestPool } from "./helpers/pglite-pool";
import { ROLE_SCHEMA } from "@/lib/roles-schema";
import { PROJECT_SCHEMA } from "@/lib/projects-schema";
import { COLLABORATION_SCHEMA } from "@/lib/collaboration-schema";
import { FINANCE_SCHEMA } from "@/lib/finance-schema";
import { DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA } from "@/lib/demos-schema";
import { HOSTING_SCHEMA } from "@/lib/hosting-schema";

/** Wave 3: upgrading a database that holds Wave 2 data, more than once. Wave 3 changed no other schema, so Wave 2 = all but HOSTING_SCHEMA. */
let t: Awaited<ReturnType<typeof createTestPool>>;
before(async () => { t = await createTestPool(); });
after(async () => { await t.db.close(); });
const q = async (sql: string, params: unknown[] = []) => (await t.pool.query(sql, params)).rows;
const WAVE2 = [ROLE_SCHEMA, PROJECT_SCHEMA, COLLABORATION_SCHEMA, FINANCE_SCHEMA, DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA];
const migrate = async () => { for (const sql of [...WAVE2, HOSTING_SCHEMA]) await t.db.exec(sql); };
const tables = async () => (await q(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema='public' ORDER BY 1`)).map((r) => String(r.t));
const dump = async (names: string[], without: string[] = []) => Object.fromEntries(await Promise.all(names.map(async (name) => [name, (await q(`SELECT * FROM "${name}" ORDER BY 1,2`)).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !without.includes(k))))])));

test("a Wave 2 database upgrades in place, twice, with every old row the same", async () => {
  for (const sql of [BASE_AUTH_SCHEMA, ...WAVE2]) await t.db.exec(sql);
  for (const [id, role] of [["boss", "ADMIN"], ["sally", "SALES"], ["pm", "PROJECT_MANAGER"]]) { await q(`INSERT INTO "user"(id,name,email) VALUES($1,$1,$2)`, [id, `${id}@gameplan.example`]); await q(`INSERT INTO app_user_role(user_id,role) VALUES($1,$2)`, [id, role]); }
  const [{ id: folder }] = await q(`INSERT INTO demo_folder(name) VALUES('Acme') RETURNING id`);
  const demo = async (title: string, owner: string | null) => String((await q(`INSERT INTO demo(title,url,description,owner_id,folder_id) VALUES($1,'https://d.example.com','Old',$2,$3) RETURNING id`, [title, owner, folder]))[0].id);
  const won = await demo("Won", "sally"), open = await demo("Open", null);
  await q(`INSERT INTO demo_guest(demo_id,name,email,password_hash,starts_at,ends_at) VALUES($1,'G','g@guest.example','x:y','2026-01-01','2027-01-01')`, [open]);
  const [{ id: project }] = await q(`INSERT INTO project(slug,title,client_name,status,manager_id) VALUES('won','Won','Acme','PLANNED','pm') RETURNING id`);
  await q(`INSERT INTO project_conversion(project_id,demo_id,accepted_title,accepted_url,converted_by) VALUES($1,$2,'Won','https://d.example.com','sally')`, [project, won]);
  await q(`INSERT INTO project_demo_link(project_id,demo_id) VALUES($1,$2)`, [project, won]);
  await t.db.exec(FINANCE_SCHEMA); // gives the project its (empty) finance summary, as creating one in the app does
  const old = await tables(), NEW = ["archived_at", "accepted_repository_id", "accepted_repository", "accepted_deployment_url"], before = await dump(old);

  await migrate();
  assert.deepEqual(await dump(old, NEW), before, "every old row and value is still there");
  assert.deepEqual((await tables()).filter((n) => !old.includes(n)), ["demo_deployment", "demo_hosting", "github_delivery", "github_installation", "github_repository", "hosting_check"]);
  for (const name of ["demo_hosting", "github_installation"]) assert.deepEqual(await q(`SELECT * FROM ${name}`), [], "nothing is guessed: old demos stay plain links");
  assert.deepEqual(await q(`SELECT DISTINCT archived_at FROM demo`), [{ archived_at: null }]);

  // used, then migrated again
  await q(`INSERT INTO github_installation(id,account_login) VALUES(1,'itsorg')`);
  await q(`INSERT INTO github_repository(id,installation_id,owner_id,owner,name,demo_allowed) VALUES(2,1,3,'itsorg','site',true)`);
  await q(`INSERT INTO demo_hosting(demo_id,request_key,repository_id,branch,framework,kind,resource_name) VALUES($1,'11111111-1111-4111-8111-111111111111',2,'main','Static site','STATIC','gpdemo-x')`, [open]);
  await q(`INSERT INTO demo_deployment(demo_id,trigger,branch) VALUES($1,'FIRST','main')`, [open]);
  await q(`UPDATE demo SET archived_at=now() WHERE id=$1`, [won]);
  const used = await dump(await tables());
  await migrate();
  assert.deepEqual(await dump(await tables()), used, "a second run changes nothing");

  const code = (c: string[]) => (e: unknown) => c.includes((e as { code: string }).code);
  await assert.rejects(q(`DELETE FROM demo WHERE id=$1`, [open]), code(["23503", "23001"]), "a demo with hosting can't be deleted");
  await assert.rejects(q(`INSERT INTO demo_deployment(demo_id,trigger,branch) VALUES($1,'RETRY','main')`, [open]), code(["23505"]), "one waiting request per demo");
  await assert.rejects(q(`INSERT INTO github_installation(id,account_login) VALUES(9,'second')`), code(["23505"]), "one connected account");
  await assert.rejects(q(`UPDATE demo_hosting SET state='GONE' WHERE demo_id=$1`, [open]), code(["23514"]));
});
