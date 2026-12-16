import { strict as assert } from "node:assert";
import { after, before, beforeEach, test } from "node:test";
import { addProject } from "./helpers/seed";
import { signInAs } from "./helpers/wave2";
import { installWave3, pkg, STATIC, type World } from "./helpers/wave3";

/** Wave 3: winning, disconnecting and deleting a deployed demo, and what is left behind. */
let w: World;
before(async () => { w = await installWave3(); });
beforeEach(() => signInAs(null));
after(() => w.close());
const SERVER = { "package.json": pkg({ scripts: { build: "x" }, dependencies: { next: "16" }, devDependencies: { "@opennextjs/cloudflare": "1" } }), "wrangler.jsonc": "{}" };
const conversion = async (demo: string) => (await w.rows(`SELECT * FROM project_conversion WHERE demo_id=$1`, [demo]))[0];

test("17 a deployed demo becomes a project with the version that was online; one that never worked is refused", async () => {
  const repo = await w.repo("seventeen", STATIC), never = await w.demo(repo, { title: "Never" });
  assert.equal((await w.convert(never, w.who.sally)).status, 409, "still waiting");
  await w.work(); await w.finish(never, "failure");
  const refused = await w.convert(never, w.who.sally);
  assert.equal(refused.status, 409); assert.match(refused.body.error, /no working version/);
  assert.equal(await conversion(never), undefined);

  const id = await w.live(repo, { title: "Won" }), [first] = await w.deployments(id);
  w.fake.push(repo, "main", STATIC, "Broken later"); await w.work(id); await w.finish(id, "failure");
  const won = await w.convert(id, w.who.sally);
  assert.equal(won.status, 201);
  const c = await conversion(id);
  assert.deepEqual([c.accepted_commit, c.accepted_deployment_id, c.accepted_deployment_url, String(c.accepted_repository_id), c.accepted_repository, c.accepted_url], [first.commit_sha, first.provider_id, first.url, String(repo.id), "itsorg/seventeen", await w.url(id)], "the version that worked, not the newest attempt");
  assert.deepEqual(await w.rows(`SELECT staging_url,production_url FROM project WHERE id=$1`, [won.body.projectId]), [{ staging_url: null, production_url: null }]);
  assert.deepEqual([(await w.convert(id, w.who.sally)).body.projectId, (await w.convert(id, w.who.sally)).status], [won.body.projectId, 200]);
});

test("18 the accepted version stays the same after later updates, a rename and the end of the hosting", async () => {
  const repo = await w.repo("eighteen", STATIC), id = await w.live(repo, { title: "Kept" });
  const { projectId } = (await w.convert(id, w.who.sally)).body, accepted = await conversion(id);
  const sha = w.fake.push(repo, "main", STATIC, "After the deal"); await w.work(id); await w.finish(id);
  assert.equal((await w.view(id)).live?.commit, sha, "the demo itself goes on");
  repo.name = "eighteen-v2";
  await w.deliver("repository", { action: "renamed", installation: { id: w.account }, repository: { id: repo.id, name: repo.name, owner: repo.owner, private: true, default_branch: "main", archived: false } });
  await w.work(id);
  assert.equal((await w.view(id)).repository, "itsorg/eighteen-v2");
  assert.equal((await w.act(id, "delete", w.who.sally, "Kept")).status, 403, "only an admin, once it is a project");
  assert.equal((await w.act(id, "delete", w.who.boss, "Kept")).status, 202);
  await w.work();
  assert.deepEqual(await conversion(id), accepted);
  const { getProject } = await import("@/lib/workspace-read");
  assert.equal((await getProject(String(projectId))).accepted_demo?.commit, accepted.accepted_commit);
});

for (const [kind, files] of [["static", STATIC], ["server", SERVER]] as const) test(`19 disconnecting stops automatic updates and keeps the site; reconnecting brings the newest version (${kind})`, async () => {
  const repo = await w.repo(`nineteen-${kind}`, files), id = await w.live(repo), url = await w.url(id), commit = (await w.view(id)).live?.commit;
  assert.equal((await w.act(id, "disconnect", w.who.sally)).status, 202);
  assert.equal((await w.act(id, "disconnect", w.who.sally)).status, 202, "asking twice is fine");
  await w.work();
  const sha = w.fake.push(repo, "main", files, "While disconnected");
  await w.deliver("push", w.pushEvent(repo, "main", sha));
  await w.work(id);
  const v = await w.view(id);
  assert.deepEqual([(await w.builds(id)).length, v.live?.commit, v.label, await w.url(id)], [1, commit, "Live, updates off", url]);
  assert.equal(w.fake.admits(new URL(url).hostname, "sally@gameplan.example"), true, "people with access still get in");
  assert.equal((await w.act(id, "deploy")).status, 409);
  assert.equal((await w.act(id, "reconnect", w.who.sally)).status, 202);
  await w.work(); await w.finish(id);
  assert.deepEqual([(await w.view(id)).live?.commit, (await w.builds(id)).length, (await w.view(id)).label], [sha, 2, "Live"]);
});

for (const [kind, files] of [["static", STATIC], ["server", SERVER]] as const) test(`20 deleting the hosting removes only what was made for that demo (${kind})`, async () => {
  const repo = await w.repo(`twenty-${kind}`, files), id = await w.live(repo, { title: "Out" }), stays = await w.live(repo, { title: "Stays" });
  // things of the company that have nothing to do with demos
  const { pages, scripts, access, connections } = w.fake, site = { ...structuredClone([...pages.values()][0] ?? {}), id: "site", name: "company-site", subdomain: "company-site.pages.dev" };
  if (site.source) pages.set("company-site", site as never);
  scripts.set("company-api", "tagapi"); connections.set("tagapi", { repo_id: String(repo.id), branch: "main", settings: {} });
  access.set("company", { id: "company", name: "company-admin", destinations: [{ uri: "admin.example.com" }], policies: [], revoked: 0 });
  const h = await w.hosting(id), before = { pages: [...pages.keys()], scripts: [...scripts.keys()], access: [...access.keys()], connections: [...connections.keys()] };
  assert.equal((await w.act(id, "delete", w.who.sally, "out")).status, 400, "the title has to be typed");
  assert.equal((await w.act(id, "delete", w.who.sally)).status, 400);
  assert.equal((await w.remove(id, w.who.sally)).status, 409, "the demo can't go before its hosting");
  assert.equal((await w.act(id, "delete", w.who.sally, "Out")).status, 202);
  assert.equal((await w.act(id, "deploy")).status, 409);
  w.fake.log.length = 0;
  await w.work();
  const without = (list: string[], ...gone: unknown[]) => list.filter((x) => !gone.includes(x));
  assert.deepEqual({ pages: [...pages.keys()], scripts: [...scripts.keys()], access: [...access.keys()], connections: [...connections.keys()] },
    { pages: without(before.pages, h.resource_name), scripts: without(before.scripts, h.resource_name), access: without(before.access, h.access_app_id), connections: without(before.connections, h.resource_id) });
  for (const c of w.fake.log.filter((x) => x.method === "DELETE")) assert.ok([h.resource_name, h.resource_id, h.access_app_id].some((own) => c.path.split("/").includes(String(own))), c.path);
  assert.equal((await w.hosting(id)).state, "DELETED"); assert.equal(await w.url(id), "");
  assert.equal((await w.view(stays)).label, "Live");
  assert.equal((await w.remove(id, w.who.sally)).status, 200);
  assert.equal(await w.count(`SELECT (SELECT count(*) FROM demo WHERE id=$1)+(SELECT count(*) FROM demo_hosting WHERE demo_id=$1)+(SELECT count(*) FROM demo_deployment WHERE demo_id=$1)`, [id]), 0);
  if (site.source) pages.delete("company-site");
  scripts.delete("company-api"); access.delete("company"); connections.delete("tagapi");
});

test("22 deleting the hosting or the demo leaves its project", async () => {
  const repo = await w.repo("twentytwo", STATIC), won = await w.live(repo, { title: "Won too" }), { projectId } = (await w.convert(won, w.who.sally)).body;
  const project = () => w.rows(`SELECT * FROM project WHERE id=$1`, [projectId]), before = await project();
  await w.act(won, "delete", w.who.boss, "Won too"); await w.work();
  assert.equal((await w.hosting(won)).state, "DELETED");
  assert.equal((await w.remove(won)).status, 409);
  assert.deepEqual([await project(), await w.count(`SELECT count(*) FROM demo WHERE id=$1`, [won])], [before, 1]);
  // a demo that is only linked to a project goes; the project stays
  const other = await addProject(w.db.pool, "linked", "Linked", "Acme", []), shown = await w.live(repo, { title: "Shown" });
  await w.db.pool.query(`INSERT INTO project_demo_link(project_id,demo_id) VALUES($1,$2)`, [other, shown]);
  await w.act(shown, "delete", w.who.boss, "Shown"); await w.work();
  assert.equal((await w.remove(shown)).status, 200);
  assert.deepEqual([await w.count(`SELECT count(*) FROM project WHERE id=$1`, [other]), await w.count(`SELECT count(*) FROM project_demo_link WHERE project_id=$1`, [other])], [1, 0]);
});

const DELETE: [string, Record<string, string>, RegExp[]][] = [["static", STATIC, [/DELETE .*\/pages\/projects\//, /DELETE .*\/access\/apps\//]], ["server", SERVER, [/DELETE .*\/builds\/workers\//, /DELETE .*\/workers\/scripts\//, /DELETE .*\/access\/apps\//]]];
for (const [kind, files, steps] of DELETE) test(`23 a clean-up that fails at any step can be finished later, and our record stays until then (${kind})`, async () => {
  const repo = await w.repo(`clean-${kind}`, files);
  for (const step of steps) for (const how of [{ status: 500 }, { status: 403 }, { lost: true }]) {
    const id = await w.live(repo, { title: "Away" }), was = await w.hosting(id), label = `${step} ${JSON.stringify(how)}`;
    await w.act(id, "delete", w.who.boss, "Away");
    w.fake.fail(step, how);
    await w.work();
    const h = await w.hosting(id), v = await w.view(id);
    assert.deepEqual([h.state, h.resource_name, h.resource_id, h.access_app_id, v.label, Boolean(v.note)], ["DELETING", was.resource_name, was.resource_id, was.access_app_id, "Deletion not finished", true], label);
    assert.equal((await w.remove(id)).status, 409, label);
    await assert.rejects(w.db.pool.query(`DELETE FROM demo WHERE id=$1`, [id]), /foreign key/, "nor in the database");
    assert.equal((await w.act(id, "delete", w.who.boss, "Away")).status, 202, "asking again tries at once");
    await w.work();
    assert.deepEqual([(await w.hosting(id)).state, w.fake.pages.has(String(was.resource_name)), w.fake.scripts.has(String(was.resource_name)), w.fake.access.has(String(was.access_app_id))], ["DELETED", false, false, false], label);
  }
});

test("23b a site with more versions than Cloudflare deletes at once goes in steps", async () => {
  const id = await w.live(await w.repo("many", STATIC), { title: "Many" }), h = await w.hosting(id), name = String(h.resource_name);
  for (let i = 0; i < 130; i++) w.fake.finish(w.fake.start(name, "main", "push", h.repository_id));
  await w.act(id, "delete", w.who.boss, "Many");
  for (let i = 0; i < 6 && (await w.hosting(id)).state !== "DELETED"; i++) await w.work(id);
  assert.deepEqual([(await w.hosting(id)).state, w.fake.pages.has(name)], ["DELETED", false]);
});

test("23c deleting also removes an Access rule whose creation was never confirmed to us", async () => {
  const id = await w.demo(await w.repo("orphan", STATIC), { title: "Orphan" }), name = String((await w.hosting(id)).resource_name);
  w.fake.fail(/POST .*\/access\/apps$/, { lost: true });
  await w.work();
  await w.act(id, "delete", w.who.boss, "Orphan"); await w.work();
  assert.equal((await w.hosting(id)).state, "DELETED");
  assert.deepEqual([w.fake.pages.has(name), [...w.fake.access.values()].some((a) => a.name === name)], [false, false], "nothing with the demo's name is left");
});
