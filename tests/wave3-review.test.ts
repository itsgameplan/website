import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { enableAll } from "./helpers/seed";
import { installWave3, pkg, STATIC, type World } from "./helpers/wave3";

/** Wave 3: one regression test per finding of the independent review, and two found while the screens were checked. */
let w: World;
before(async () => { w = await installWave3(); enableAll(); });
after(() => w.close());
const host = async (id: string) => String((await w.hosting(id)).host);
const ACCESS = /POST .*\/access\/apps$/;

test("a public demo is not called private until Cloudflare confirmed it", async () => {
  const repo = await w.repo("closing", STATIC), id = await w.live(repo, { visibility: "PUBLIC" }, w.who.boss);
  assert.equal((await w.view(id)).label, "Live");
  for (const close of [() => w.configure(id, { visibility: "PRIVATE" }), () => w.archive(id, true)]) {
    w.fake.fail(ACCESS, { status: 403 }, 50);
    await close(); await w.work(id);
    assert.equal(w.fake.admits(await host(id), "stranger@example.com"), "anybody");
    assert.deepEqual([(await w.view(id)).label, (await w.view(id)).exposed], ["Not private", true]);
    w.fake.healthy(); await w.work(id);
    assert.equal(w.fake.admits(await host(id), "stranger@example.com"), false);
    assert.equal((await w.view(id)).exposed, false);
    await w.archive(id, false); await w.configure(id, { visibility: "PUBLIC" }); await w.work(id);
  }
});

test("a rule deleted by hand in Cloudflare is noticed and made again", async () => {
  const id = await w.live(await w.repo("repair", STATIC));
  w.fake.access.delete(String((await w.hosting(id)).access_app_id));
  await w.work(id);
  assert.equal((await w.view(id)).label, "Not private");
  assert.ok(new Date(String((await w.hosting(id)).due_at)).getTime() - Date.now() <= 5 * 60_000, "looked at again soon");
  await w.work(id); await w.work(id);
  assert.deepEqual([w.fake.admits(await host(id), "stranger@example.com"), (await w.view(id)).label], [false, "Live"]);
});

test("privacy can be changed while GitHub can't be reached", async () => {
  const id = await w.live(await w.repo("offline", STATIC), { visibility: "PUBLIC" }, w.who.boss);
  w.fake.fail(/api\.github\.com/, { down: true }, 50);
  assert.equal((await w.configure(id, { visibility: "PRIVATE" })).status, 202);
  await w.work(id);
  assert.equal(w.fake.admits(await host(id), "stranger@example.com"), false);
});

test("withdrawing a repository's approval stops its updates, approving it again turns them on", async () => {
  const { allowRepository } = await import("@/lib/hosting/repositories");
  const repo = await w.repo("withdrawn", STATIC), id = await w.live(repo), builds = async () => (await w.builds(id)).length, before = await builds();
  await allowRepository(repo.id, false); await w.work();
  w.fake.push(repo, "main", STATIC, "Not wanted");
  assert.deepEqual([await builds(), (await w.view(id)).live !== null], [before, true]);
  await allowRepository(repo.id, true); await w.work();
  w.fake.push(repo, "main", STATIC, "Wanted");
  assert.equal(await builds(), before + 1);
});

test("new settings saved while an older look fails are still built", async () => {
  const repo = await w.repo("newer", STATIC), id = await w.demo(repo, {}, w.who.boss);
  w.fake.during(/POST .*\/pages\/projects$/, async () => { await w.configure(id, { buildCommand: "npm run other" }); });
  w.fake.fail(/POST .*\/pages\/projects$/, { status: 400 });
  await w.work(); await w.work(id); await w.finish(id);
  assert.equal((await w.view(id)).label, "Live");
});

test("a build whose request was cancelled on the way is still seen", async () => {
  const repo = await w.repo("crossing", STATIC), id = await w.demo(repo, {}, w.who.boss);
  w.fake.during(/POST .*\/deployments$/, () => w.configure(id, { buildCommand: "npm run other" }));
  await w.work(); await w.work(id);
  const known = (await w.rows<{ provider_id: string }>(`SELECT provider_id FROM demo_deployment WHERE demo_id=$1 AND provider_id IS NOT NULL AND status<>'CANCELLED'`, [id])).map((r) => r.provider_id);
  assert.deepEqual((await w.builds(id)).map((b) => b.id).filter((b) => !known.includes(b)), []);
});

test("two wrangler files, or one too large to read, are refused", async () => {
  const app = { "package.json": pkg({ scripts: { build: "next build" }, dependencies: { next: "16" }, devDependencies: { "@opennextjs/cloudflare": "1" } }) };
  for (const [name, files] of [["two", { ...app, "wrangler.jsonc": `{"name":"a"}`, "wrangler.json": `{"d1_databases":[]}` }], ["large", { ...app, "wrangler.json": `{"name":"${"a".repeat(300_000)}"}` }]] as const) {
    const repo = await w.repo(name, files), { body } = await w.inspect(w.who.sally, { id: String(repo.id) });
    assert.equal(body.detection.kind, null); assert.match(body.detection.reason, /exactly one wrangler file/);
  }
});

test("many due demos leave room for intelligence jobs, which stay off with their switch", async () => {
  const { runWorker } = await import("@/lib/intelligence/worker"), { enqueue } = await import("@/lib/intelligence/jobs");
  await w.db.pool.query(`UPDATE demo_hosting SET due_at=now() WHERE state<>'DELETED'`);
  const status = async (key: string) => (await w.rows<{ status: string }>(`SELECT status FROM intelligence_job WHERE idempotency_key=$1`, [key]))[0].status;
  await w.db.pool.query(`UPDATE intelligence_job SET status='SUCCEEDED'`);
  await enqueue("EXPIRE_SUGGESTIONS", { idempotencyKey: "fair" });
  process.env.PROJECT_INTELLIGENCE_ENABLED = "false";
  try { await runWorker({ maxJobs: 2 }); assert.notEqual(await status("fair"), "SUCCEEDED"); } finally { process.env.PROJECT_INTELLIGENCE_ENABLED = "true"; }
  await w.db.pool.query(`UPDATE demo_hosting SET due_at=now() WHERE state<>'DELETED'`);
  await w.db.pool.query(`UPDATE intelligence_job SET run_after=now()-interval '1 day' WHERE idempotency_key='fair'`);
  await runWorker({ maxJobs: 2 });
  assert.equal(await status("fair"), "SUCCEEDED");
});

test("a project doesn't link to an accepted demo that is no longer online", async () => {
  const { getProject } = await import("@/lib/workspace-read"), id = await w.live(await w.repo("won", STATIC));
  const { projectId } = (await w.convert(id, w.who.sally)).body, link = async () => (await getProject(String(projectId))).accepted_demo?.url;
  assert.equal(await link(), `https://${await host(id)}/`);
  await w.act(id, "unpublish");
  assert.equal(await link(), "");
});

test("the webhook stops reading a body that is too large, whatever its header says", async () => {
  const { POST } = await import("@/app/api/integrations/github/webhook/route");
  let sent = 0;
  const body = new ReadableStream({ pull(c) { sent++; c.enqueue(new Uint8Array(1024 * 1024)); if (sent > 60) c.close(); } });
  const res = await POST(new Request("http://localhost:3000/w", { method: "POST", body, duplex: "half" } as RequestInit));
  assert.deepEqual([res.status, sent < 30], [413, true]);
});
