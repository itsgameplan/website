import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { ENV } from "./helpers/fake-providers";
import { signInAs } from "./helpers/wave2";
import { installWave3, MINUTE, pkg, STATIC, type World } from "./helpers/wave3";

/** Wave 3: from a request to a site that is online, what pushes do, and what happens when something goes wrong half-way. */
let w: World;
before(async () => { w = await installWave3(); });
beforeEach(() => signInAs(null));
after(() => w.close());
const START = /POST .*\/deployments$/;
const SERVER = { "package.json": pkg({ scripts: { build: "x" }, dependencies: { next: "16" }, devDependencies: { "@opennextjs/cloudflare": "1" } }), "wrangler.jsonc": "{}" };

test("10 a successful build updates the address and the status, and its owner is told once", async () => {
  const id = await w.demo(await w.repo("ten", STATIC));
  await w.work();
  assert.deepEqual([await w.url(id), (await w.view(id)).label], ["", "Building…"], "no address before it works");
  await w.finish(id);
  const h = await w.hosting(id), v = await w.view(id);
  assert.equal(await w.url(id), `https://${h.resource_name}.pages.dev/`);
  assert.deepEqual([v.label, v.live?.status, v.problem, v.exposed], ["Live", "READY", null, false]);
  await w.work(id);
  assert.deepEqual(await w.notices("DEMO_LIVE", id), [{ user_id: "sally", title: "Demo is online" }]);
});

test("11 a failed build keeps the last good version online; a failed first build gives no address", async () => {
  const repo = await w.repo("eleven", STATIC), id = await w.live(repo), url = await w.url(id), good = (await w.view(id)).live!;
  w.fake.push(repo, "main", STATIC, "Broken");
  await w.work(id); await w.finish(id, "failure"); await w.work(id);
  const v = await w.view(id);
  assert.deepEqual([await w.url(id), v.live?.id, v.live?.commit, v.latest?.message, v.label], [url, good.id, good.commit, "Broken", "Update failed"]);
  assert.match(v.note!, /last working version is still online/);
  assert.equal((await w.notices("DEMO_FAILED", id)).length, 1);
  assert.equal((await w.act(id, "deploy", w.who.sally)).status, 202);
  await w.work(id); await w.finish(id);
  assert.deepEqual([(await w.deployments(id)).map((d) => d.trigger), (await w.view(id)).label], [["FIRST", "PUSH", "RETRY"], "Live"]);

  const never = await w.demo(await w.repo("never", STATIC));
  await w.work(); await w.finish(never, "failure");
  assert.deepEqual([await w.url(never), (await w.view(never)).live, (await w.view(never)).label], ["", null, "Failed"]);
});

test("12 a push to the configured branch is picked up, and we never start a second build for it", async () => {
  for (const [name, files] of [["twelve", STATIC], ["twelve-server", SERVER]] as const) {
    const repo = await w.repo(name, files), id = await w.live(repo), asked = w.fake.asked();
    // GitHub tells us before Cloudflare has started anything
    const early = "a".repeat(40);
    assert.equal(await w.deliver("push", w.pushEvent(repo, "main", early)), 204);
    assert.equal(await w.work(), 1, "looked at at once");
    assert.ok(new Date(String((await w.hosting(id)).due_at)).getTime() < Date.now() + MINUTE, "and again soon");
    const sha = w.fake.push(repo, "main", files, "Second");
    await w.deliver("push", w.pushEvent(repo, "main", sha, Date.now() + 2000));
    await w.work();
    assert.equal((await w.view(id)).label, "Updating…");
    await w.finish(id);
    const v = await w.view(id);
    assert.deepEqual([v.live?.commit, v.live?.trigger, v.label], [sha, "PUSH", "Live"]);
    assert.deepEqual([w.fake.asked() - asked, (await w.deployments(id)).length], [0, 2]);
  }
});

test("12b without a webhook the worker finds a push by itself", async () => {
  const repo = await w.repo("quiet", STATIC);
  delete process.env.GITHUB_APP_WEBHOOK_SECRET;
  try {
    const id = await w.live(repo);
    const due = new Date(String((await w.hosting(id)).due_at)).getTime() - Date.now();
    assert.ok(due > 0 && due <= 15 * MINUTE, `next look in ${due} ms`);
    const sha = w.fake.push(repo, "main");
    await w.work(id); await w.finish(id);
    assert.equal((await w.view(id)).live?.commit, sha);
  } finally { process.env.GITHUB_APP_WEBHOOK_SECRET = ENV.GITHUB_APP_WEBHOOK_SECRET; }
});

test("13 a push to another branch, a tag or a deleted branch does nothing", async () => {
  const repo = await w.repo("thirteen", STATIC), other = await w.repo("other", STATIC), id = await w.live(repo), before = await w.hosting(id), builds = w.fake.builds.length;
  const sha = w.fake.push(repo, "feature", STATIC), good = w.pushEvent(repo, "main", sha);
  for (const event of [w.pushEvent(repo, "feature", sha), w.pushEvent(repo, "main-2", sha), { ...good, ref: "refs/tags/main" }, { ...good, deleted: true, after: "0".repeat(40) }, { ...good, after: "not a commit" }, w.pushEvent(other, "main", sha)]) assert.equal(await w.deliver("push", event), 204);
  assert.deepEqual(await w.hosting(id), before);
  assert.deepEqual([await w.work(), w.fake.builds.length], [0, builds]);
});

test("14 webhooks: a repeat does nothing, a bad signature or a missing secret is refused", async () => {
  const repo = await w.repo("fourteen", STATIC), id = await w.live(repo), event = w.pushEvent(repo, "main", "b".repeat(40)), delivery = randomUUID();
  const wake = async () => Number((await w.hosting(id)).wake), before = await wake();
  for (const bad of [{ signature: null }, { signature: "sha256=" }, { signature: "sha256=zz" }, { signature: `sha1=${"0".repeat(40)}` }, { signature: `sha256=${"0".repeat(64)}` }, { secret: "someone else's secret, long enough" }]) assert.equal(await w.deliver("push", event, { id: delivery, ...bad }), 401);
  assert.equal(await w.count(`SELECT count(*) FROM github_delivery WHERE delivery_id=$1`, [delivery]), 0, "a refused delivery is not remembered");
  for (let i = 0; i < 3; i++) assert.equal(await w.deliver("push", event, { id: delivery }), 204);
  assert.equal(await wake(), before + 1);
  assert.equal(await w.deliver("push", event, { id: "x" }), 400);
  for (const secret of [undefined, "short"]) {
    if (secret) process.env.GITHUB_APP_WEBHOOK_SECRET = secret; else delete process.env.GITHUB_APP_WEBHOOK_SECRET;
    assert.equal(await w.deliver("push", event, { secret: secret ?? "" }), 404);
  }
  process.env.GITHUB_APP_WEBHOOK_SECRET = ENV.GITHUB_APP_WEBHOOK_SECRET;
  assert.equal(await wake(), before + 1);
});

test("15 late webhooks and builds that finish out of order never put an older version back", async () => {
  const repo = await w.repo("fifteen", STATIC), id = await w.live(repo), now = Date.now();
  const one = w.fake.push(repo, "main", STATIC, "One"), two = w.fake.push(repo, "main", STATIC, "Two");
  await w.deliver("push", w.pushEvent(repo, "main", two, now + 10_000));
  await w.deliver("push", w.pushEvent(repo, "main", one, now));
  assert.equal((await w.hosting(id)).pushed_commit, two);
  await w.work(id);
  const [, b1, b2] = await w.builds(id);
  w.fake.finish(b2); await w.work(id);
  assert.equal((await w.view(id)).live?.commit, two);
  w.fake.finish(b1); await w.work(id);
  assert.deepEqual([(await w.view(id)).live?.commit, (await w.view(id)).latest?.commit], [two, two]);
  // a finished attempt stays as it ended
  b2.outcome = "failure"; await w.work(id);
  assert.equal((await w.view(id)).live?.status, "READY");
});

test("16 a paused or removed GitHub connection is shown, blocks new deployments with a reason, and can be repaired", async () => {
  const repo = await w.repo("sixteen", STATIC), id = await w.live(repo), url = await w.url(id), installation = { id: w.account };
  const blocked = async (reason: RegExp, status: string) => {
    const refused = await w.act(id, "deploy", w.who.sally), v = await w.view(id);
    assert.equal(refused.status, 409); assert.match(refused.body.error, reason);
    assert.match(v.repositoryProblem!, reason); assert.equal(v.label, "Live"); assert.equal(await w.url(id), url);
    assert.ok((await w.post(w.who.sally, { repositoryId: repo.id })).status >= 400);
    if (status) assert.equal((await w.settings()).body.github.account.status, status);
  };
  await w.deliver("installation", { action: "suspend", installation });
  await blocked(/paused.*resume/, "SUSPENDED");
  await w.deliver("installation", { action: "unsuspend", installation });
  assert.equal((await w.view(id)).label, "Live"); assert.equal((await w.view(id)).repositoryProblem, null);
  await w.deliver("installation_repositories", { action: "removed", installation, repositories_removed: [{ id: repo.id }] });
  await blocked(/no longer lets us read/, "CONNECTED");
  assert.equal((await w.settings({ action: "refresh" })).status, 200);
  assert.equal((await w.view(id)).repositoryProblem, null, "Refresh finds it again, still approved");

  // uninstalled without a webhook: noticed on Refresh. Installed again, GitHub gives the account a new id
  const old = w.fake.installations.get(w.account)!;
  w.fake.installations.delete(w.account);
  assert.equal((await w.settings({ action: "refresh" })).status, 200);
  await blocked(/no longer connected.*reconnect/, "REVOKED");
  assert.match((await w.settings()).body.github.check.message, /Install the app again/);
  const again = w.fake.addInstallation(old.login);
  for (const r of w.fake.repos.values()) if (r.installation === w.account) r.installation = again;
  assert.equal((await w.settings({ action: "connect", account: again })).status, 200);
  assert.equal((await w.act(id, "deploy", w.who.sally)).status, 202);
  await w.work(id); await w.finish(id);
  assert.equal((await w.view(id)).label, "Live");
  // back to the first account for the other tests
  w.fake.installations.set(w.account, old);
  for (const r of w.fake.repos.values()) if (r.installation === again) r.installation = w.account;
  w.fake.installations.delete(again);
  assert.equal((await w.settings({ action: "connect", account: w.account })).status, 200);
});

test("16b a request that waits while the connection is removed ends with the reason", async () => {
  const id = await w.demo(await w.repo("waits", STATIC)), asked = w.fake.asked();
  await w.deliver("installation", { action: "deleted", installation: { id: w.account } });
  await w.work(id);
  const v = await w.view(id);
  assert.deepEqual([v.latest?.status, w.fake.asked()], ["FAILED", asked]); assert.match(v.latest!.failure!, /no longer connected/);
  assert.equal((await w.settings({ action: "connect", account: w.account })).status, 200);
});

const CREATE: [string, Record<string, string>, RegExp[]][] = [
  ["static", STATIC, [/POST .*\/pages\/projects$/, /POST .*\/access\/apps$/, /POST .*revoke_tokens$/, /PATCH .*\/pages\/projects\//, START]],
  ["server", SERVER, [/PUT .*\/workers\/scripts\//, /POST .*\/subdomain$/, /POST .*\/access\/apps$/, /POST .*\/builds\/workers$/, /POST .*\/builds$/]],
];
for (const [kind, files, steps] of CREATE) test(`27 the answer to any step is lost after it was done (${kind}): the next look continues and nothing is made twice`, async () => {
  const repo = await w.repo(`lost-${kind}`, files);
  for (const step of steps) {
    const id = await w.demo(repo), asked = w.fake.asked(), name = String((await w.hosting(id)).resource_name);
    w.fake.fail(step, { lost: true });
    await w.work();
    assert.equal((await w.hosting(id)).failures, 1, `${step} was reached`);
    await w.work(id); await w.finish(id);
    assert.equal((await w.view(id)).label, "Live", String(step));
    assert.deepEqual([w.fake.asked() - asked, [...w.fake.access.values()].filter((a) => a.name === name).length, (await w.deployments(id)).length], [1, 1, 1], String(step));
  }
});

test("27b a worker that dies gives its demo back after five minutes, not before", async () => {
  const id = await w.demo(await w.repo("dies", STATIC));
  await w.db.pool.query(`UPDATE demo_hosting SET locked_at=now()-interval '4 minutes', locked_by='dead' WHERE demo_id=$1`, [id]);
  assert.equal(await w.work(), 0);
  await w.db.pool.query(`UPDATE demo_hosting SET locked_at=now()-interval '6 minutes' WHERE demo_id=$1`, [id]);
  await w.work(); await w.finish(id);
  assert.equal((await w.view(id)).label, "Live");
});

test("27c a build request that never arrived is sent again, but only after it had time to appear", async () => {
  const id = await w.demo(await w.repo("silent", STATIC)), asked = w.fake.asked();
  w.fake.fail(START, { down: true });
  await w.work(); await w.work(id);
  assert.equal(w.fake.asked(), asked);
  await w.db.pool.query(`UPDATE demo_deployment SET dispatched_at=now()-interval '4 minutes' WHERE demo_id=$1`, [id]);
  await w.work(id); await w.finish(id);
  assert.deepEqual([w.fake.asked() - asked, (await w.view(id)).label], [1, "Live"]);
});

test("27d a build that Cloudflare can't start for an hour ends as failed instead of waiting for ever", async () => {
  const id = await w.demo(await w.repo("stuck", STATIC));
  w.fake.fail(START, { status: 500 }, 1000);
  for (let i = 0; i < 30; i++) {
    await w.work(id); // the first look again comes within seconds, then one after three minutes
    await w.db.pool.query(`UPDATE demo_deployment SET dispatched_at=dispatched_at-interval '4 minutes', created_at=created_at-interval '4 minutes' WHERE demo_id=$1`, [id]);
    await w.work(id);
  }
  assert.equal((await w.view(id)).latest?.status, "FAILED");
});

test("27e a change made while the worker is busy with the same demo is not lost", async () => {
  const repo = await w.repo("busy", STATIC), id = await w.demo(repo);
  w.fake.during(START, () => w.act(id, "unpublish"));
  await w.work();
  const h = await w.hosting(id);
  assert.equal(h.state, "UNPUBLISHED");
  assert.equal(w.fake.admits(String(h.host), "sally@gameplan.example"), false, "closed without waiting for the next routine look");
  const gone = await w.demo(repo, { title: "Gone" }), name = String((await w.hosting(gone)).resource_name);
  w.fake.during(/POST .*\/pages\/projects$/, () => w.act(gone, "delete", w.who.boss, "Gone"));
  await w.work();
  assert.deepEqual([(await w.hosting(gone)).state, w.fake.pages.has(name), [...w.fake.access.values()].some((a) => a.name === name)], ["DELETED", false, false]);
});

test("27f a rate limit is respected and a refusal is explained", async () => {
  const id = await w.demo(await w.repo("limits", STATIC));
  w.fake.fail(/POST .*\/pages\/projects$/, { status: 429, headers: { "retry-after": "600" } });
  await w.work();
  const wait = new Date(String((await w.hosting(id)).due_at)).getTime() - Date.now();
  assert.ok(wait > 9 * MINUTE && wait <= 10 * MINUTE, `${wait} ms`);
  assert.deepEqual([(await w.view(id)).label, (await w.view(id)).note], ["Queued", "Cloudflare asked us to slow down. It will be tried again."]);
  w.fake.fail(/POST .*\/pages\/projects$/, { status: 400 });
  await w.work(id);
  assert.deepEqual([(await w.view(id)).label, (await w.view(id)).latest?.failure], ["Failed", "Cloudflare did not accept the request (code 1234)."]);
  assert.equal((await w.act(id, "deploy")).status, 202);
  await w.work(id); await w.finish(id);
  assert.equal((await w.view(id)).label, "Live");
});

test("new build settings are built, also when a push was just being built with the old ones", async () => {
  const repo = await w.repo("settings", STATIC), id = await w.live(repo, {}, w.who.boss);
  w.fake.push(repo, "main", STATIC, "With the old settings"); // Cloudflare is building; we have not seen it yet
  w.fake.push(repo, "next", STATIC, "On the new branch");
  assert.equal((await w.configure(id, { branch: "next" })).status, 202);
  await w.work(id);
  for (const b of await w.builds(id)) if (b.stage !== "done") w.fake.finish(b);
  await w.work(id); await w.work(id);
  assert.equal((await w.view(id)).live?.message, "On the new branch");
});

test("build settings changed while a demo is unpublished are used when it is published again", async () => {
  const repo = await w.repo("later", STATIC), id = await w.live(repo, {}, w.who.boss);
  w.fake.push(repo, "next", STATIC, "On the new branch");
  await w.act(id, "unpublish"); await w.work(id);
  await w.configure(id, { branch: "next" }); await w.work(id);
  await w.act(id, "publish"); await w.work(id);
  for (const b of await w.builds(id)) if (b.stage !== "done") w.fake.finish(b);
  await w.work(id);
  assert.equal((await w.view(id)).live?.message, "On the new branch");
});

test("a site removed by hand in Cloudflare is said to be gone, and is online again only after a new build", async () => {
  const id = await w.live(await w.repo("vanished", STATIC)), name = String((await w.hosting(id)).resource_name);
  w.fake.pages.delete(name); w.fake.builds.splice(0, w.fake.builds.length, ...w.fake.builds.filter((b) => b.name !== name));
  await w.work(id);
  assert.deepEqual([await w.url(id), (await w.view(id)).live], ["", null]); assert.match((await w.view(id)).problem!, /Redeploy to create it again/);
  assert.equal((await w.act(id, "deploy")).status, 202);
  await w.work(id);
  assert.deepEqual([(await w.view(id)).live, await w.url(id), (await w.notices("DEMO_LIVE", id)).length], [null, "", 1], "the old success is not the new site's");
  await w.finish(id);
  assert.equal((await w.view(id)).label, "Live");
});
