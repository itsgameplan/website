import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { ENV } from "./helpers/fake-providers";
import { ctx, signInAs } from "./helpers/wave2";
import { installWave3, STATIC, type World } from "./helpers/wave3";

/** Wave 3: connecting GitHub and Cloudflare, choosing a repository and asking for a demo. Real routes, fake providers. */
let w: World;
before(async () => { w = await installWave3({ connect: false }); });
beforeEach(() => signInAs(null));
after(() => w.close());
const ROLES = ["sally", "pm", "fin", "dev"] as const;

test("02 an administrator can configure the integration, and nobody else", async () => {
  for (const role of ROLES) {
    assert.equal((await w.settings(undefined, w.who[role])).status, 403, `${role} GET`);
    for (const body of [{ action: "accounts" }, { action: "connect", account: w.account }, { action: "check-cloudflare" }, { action: "allow", repository: 1, allowed: true }, { action: "disconnect" }]) assert.equal((await w.settings(body, w.who[role])).status, 403, `${role} ${body.action}`);
  }
  assert.equal(w.fake.log.length, 0, "a refused request reaches no provider");
  // before anything is set up, the form says why and nothing can be deployed
  signInAs(w.who.sally);
  assert.deepEqual((await w.answer(w.routes.status.GET(w.req("/x")))).body, { enabled: true, ready: false, reason: "GitHub is not connected yet.", privateReady: false });

  w.fake.addRepo(w.account, "site", STATIC);
  assert.deepEqual((await w.settings({ action: "accounts" })).body, { accounts: [{ id: w.account, login: "itsorg" }] });
  const { body } = await w.settings({ action: "connect", account: w.account });
  assert.deepEqual([body.github.account.login, body.github.account.status, body.github.repositories.map((r: { name: string; allowed: boolean }) => [r.name, r.allowed])], ["itsorg", "CONNECTED", [["itsorg/site", false]]], "new repositories start unapproved");
  const checked = (await w.settings({ action: "check-cloudflare" }, w.who.owner)).body.cloudflare;
  assert.deepEqual([checked.check.ok, checked.check.access, checked.check.pin, checked.serverApps], [true, true, true, true]);
  assert.equal((await w.settings({ action: "connect", account: 999 })).status, 404, "an account that did not install the app");
  assert.equal((await w.settings({ action: "connect", account: "1; DROP" })).status, 400);
  assert.equal((await w.settings({ action: "explode" })).status, 400);

  // what is missing is said by name; switched off means off
  delete process.env.CLOUDFLARE_DEMO_API_TOKEN;
  assert.deepEqual((await w.settings()).body.cloudflare.missing, ["CLOUDFLARE_DEMO_API_TOKEN"]);
  process.env.CLOUDFLARE_DEMO_API_TOKEN = ENV.CLOUDFLARE_DEMO_API_TOKEN;
  process.env.DEMO_HOSTING_ENABLED = "false";
  assert.equal((await w.settings({ action: "refresh" })).status, 409);
  process.env.DEMO_HOSTING_ENABLED = "true";
});

test("03 a sales user can select an approved repository", async () => {
  const shop = await w.repo("nile-shop", STATIC), old = await w.repo("old-shop", STATIC, { branch: "trunk" });
  signInAs(w.who.sally);
  const list = (await w.answer(w.routes.repositories.GET(w.req("/r?search=NILE")))).body.repositories;
  assert.deepEqual(list, [{ id: String(shop.id), owner: "itsorg", name: "nile-shop", private: true, defaultBranch: "main" }]);
  w.fake.push(shop, "dev", STATIC, "Work");
  const found = (await w.inspect(w.who.sally, { id: String(shop.id) })).body;
  assert.deepEqual([found.branch, found.branchNote, found.branches, found.commit.message, found.detection.kind], ["main", null, ["main", "dev"], "First version", "STATIC"], "main is chosen first");
  const other = (await w.inspect(w.who.sally, { id: String(old.id) })).body;
  assert.equal(other.branch, "trunk"); assert.match(other.branchNote, /trunk/);
  // renamed in GitHub: found again by its id
  shop.name = "nile-store";
  assert.equal((await w.inspect(w.who.sally, { id: String(shop.id) })).body.repository.name, "nile-store");
});

test("04 a repository that is not approved, not available or not ours can't be used, also when its id is posted directly", async () => {
  const secret = await w.repo("secret", STATIC, { approve: false }), removed = await w.repo("removed", STATIC), archived = await w.repo("archived", STATIC);
  removed.gone = true; archived.archived = true;
  const stranger = w.fake.addRepo(w.fake.addInstallation("stranger"), "theirs", STATIC);
  signInAs(w.who.sally);
  const offered = (await w.answer(w.routes.repositories.GET(w.req("/r")))).body.repositories.map((r: { name: string }) => r.name);
  assert.ok(!offered.includes("secret") && !offered.includes("theirs"));
  const demos = await w.count(`SELECT count(*) FROM demo`);
  const ids: [string, unknown, number[]][] = [["unapproved", secret.id, [404]], ["gone", removed.id, [409, 404]], ["archived", archived.id, [409]], ["another account's", stranger.id, [404]], ["unknown", 1, [404]], ["nonsense", "1 OR 1=1", [404]], ["missing", "", [404]]];
  for (const [what, id, codes] of ids) {
    for (const user of [w.who.sally, w.who.boss]) {
      const made = await w.post(user, { repositoryId: id });
      assert.ok(codes.includes(made.status), `${what}: ${made.status}`);
      assert.ok(!/secret|theirs/.test(made.body.error), `${what}: its name is not given away`);
    }
    assert.ok((await w.inspect(w.who.sally, { id: String(id) })).status >= 400, what);
  }
  assert.equal((await w.post(w.who.sally, { repositoryId: (await w.repo("has-main", STATIC)).id, branch: "nope" })).status, 409, "a branch that isn't there");
  assert.equal(await w.count(`SELECT count(*) FROM demo`), demos, "nothing was made");
  // an approval that is taken back counts at once
  const brief = await w.repo("brief", STATIC);
  await w.settings({ action: "allow", repository: String(brief.id), allowed: false });
  assert.equal((await w.post(w.who.sally, { repositoryId: brief.id })).status, 404);
});

test("04b a branch name can't be used to read a repository that is not approved", async () => {
  const open = await w.repo("open", STATIC);
  await w.repo("hidden", STATIC, { approve: false });
  w.fake.log.length = 0;
  for (const branch of ["../../../itsorg/hidden/branches/main", "..%2f..%2f..%2fitsorg/hidden/branches/main"]) assert.ok((await w.inspect(w.who.sally, { id: String(open.id), branch })).status >= 400);
  assert.deepEqual(w.fake.log.filter((c) => c.path.startsWith("/repos/itsorg/hidden")).map((c) => c.path), []);
});

test("08 a valid request creates the right rows, and no page waits for Cloudflare", async () => {
  const repo = await w.repo("rows", STATIC);
  w.fake.log.length = 0;
  const made = await w.post(w.who.sally, { repositoryId: repo.id, title: " Nile ", description: "For Nile", ownerId: "sam", buildCommand: undefined });
  assert.equal(made.status, 201);
  assert.deepEqual(w.fake.log.filter((c) => c.to === "cloudflare"), []);
  const id = String(made.body.id), h = await w.hosting(id);
  const [d] = await w.rows(`SELECT title,url,description,owner_id,archived_at FROM demo WHERE id=$1`, [id]);
  assert.deepEqual(d, { title: "Nile", url: "", description: "For Nile", owner_id: "sally", archived_at: null }, "a salesperson owns what they add");
  assert.deepEqual([String(h.repository_id), h.branch, h.kind, h.visibility, h.state, h.resource_id, h.created_by], [String(repo.id), "main", "STATIC", "PRIVATE", "ACTIVE", null, "sally"]);
  assert.match(String(h.resource_name), new RegExp(`^gpdemo-${id}-[0-9a-f]{10}$`));
  const [first, ...rest] = await w.deployments(id);
  assert.deepEqual([first.trigger, first.status, first.commit_sha, first.initiated_by, first.provider_id, rest.length], ["FIRST", "QUEUED", repo.branches.main, "sally", null, 0]);
  assert.equal((await w.view(id)).label, "Queued");
  signInAs(w.who.sam);
  assert.deepEqual((await w.answer(w.routes.status.GET(w.req(`/x?ids=${id}`)))).body, { demos: [] }, "its status is only for its owner and admins");
  assert.equal((await w.post(w.who.sally, { repositoryId: repo.id, buildCommand: "npm run x" })).status, 403, "build settings are for admins");
});

test("09 the same request sent twice, or at the same moment, makes one demo and one site", async () => {
  const repo = await w.repo("twice", STATIC), requestKey = randomUUID(), before = { demos: await w.count(`SELECT count(*) FROM demo`), pages: w.fake.pages.size, asked: w.fake.asked() };
  await w.work(); before.pages = w.fake.pages.size; before.asked = w.fake.asked();
  const both = await Promise.all([w.post(w.who.sally, { repositoryId: repo.id, requestKey }), w.post(w.who.sally, { repositoryId: repo.id, requestKey })]);
  const again = await w.post(w.who.sally, { repositoryId: repo.id, requestKey });
  assert.deepEqual([...both.map((r) => r.status).sort(), again.status], [200, 201, 200]);
  assert.equal(new Set([...both, again].map((r) => r.body.id)).size, 1);
  assert.equal(await w.count(`SELECT count(*) FROM demo`), before.demos + 1);
  const id = String(again.body.id);
  for (const key of ["", "x", "1; DROP"]) assert.equal((await w.post(w.who.sally, { repositoryId: repo.id, requestKey: key })).status, 400);
  // two workers at once. PGlite has one connection, so this shows the outcome, not a lock race on separate connections
  const { runDueHosting } = await import("@/lib/hosting/reconcile");
  await Promise.all([runDueHosting("one"), runDueHosting("two")]);
  await w.work(id);
  assert.deepEqual([w.fake.pages.size - before.pages, w.fake.asked() - before.asked, [...w.fake.access.values()].filter((a) => a.name.startsWith(`gpdemo-${id}-`)).length], [1, 1, 1]);
  // a double click on Deploy
  await w.finish(id);
  await Promise.all([w.act(id, "deploy"), w.act(id, "deploy")]);
  await w.act(id, "deploy");
  await w.work(id);
  assert.equal(w.fake.asked() - before.asked, 2);
  assert.equal((await w.act(id, "deploy")).status, 409, "a build is already running");
});

test("09b a click on Deploy while the last one waits in Cloudflare's queue starts no second build", async () => {
  const id = await w.live(await w.repo("queue", STATIC)), asked = w.fake.asked();
  w.fake.options.queued = true;
  try {
    for (let i = 0; i < 2; i++) { await w.act(id, "deploy"); await w.work(id); }
  } finally { w.fake.options.queued = false; }
  assert.equal(w.fake.asked() - asked, 1);
});

test("01 demos with their own link keep working and never touch a provider", async () => {
  w.fake.log.length = 0;
  signInAs(w.who.sally);
  const body = (fields: object) => w.req("/d", "POST", w.form({ title: "By hand", ...fields }));
  assert.equal((await w.routes.demos.POST(body({ url: "javascript:alert(1)" }))).status, 400);
  const made = await w.answer(w.routes.demos.POST(body({ url: "https://mine.example.com/app" })));
  assert.equal(made.status, 201);
  const id = String(made.body.id), list = async () => (await w.answer(w.routes.demos.GET(w.req("/d")))).body.demos.find((d: { id: number }) => String(d.id) === id);
  assert.deepEqual([(await list()).url, (await list()).hosting, (await list()).archivedAt], ["https://mine.example.com/app", null, null]);
  assert.equal((await w.routes.demo.PATCH(w.req("/d", "PATCH", w.form({ title: "Renamed", url: "https://mine.example.com/two" })), ctx({ id }))).status, 200);
  const { guestAccess } = await import("@/lib/demos"), { password } = await w.guest(id, "g@manual.example");
  const opened = await guestAccess("g@manual.example", password);
  assert.ok(opened.ok && opened.demos[0].url === "https://mine.example.com/two");
  for (const action of ["deploy", "disconnect", "unpublish", "delete"]) assert.equal((await w.act(id, action, w.who.sally, "Renamed")).status, 404, action);
  assert.equal((await w.archive(id, true, w.who.sally)).status, 200);
  assert.equal((await guestAccess("g@manual.example", password)).ok, false, "archived: closed to guests");
  await w.archive(id, false, w.who.sally);
  assert.equal((await guestAccess("g@manual.example", password)).ok, true);
  assert.equal((await w.convert(id, w.who.sally)).status, 201);
  assert.equal((await w.remove(id)).status, 409, "a won demo stays");
  signInAs(w.who.sally);
  const spare = String((await w.answer(w.routes.demos.POST(body({ url: "https://spare.example.com" })))).body.id);
  assert.equal((await w.remove(spare, w.who.sally)).status, 200);
  assert.deepEqual(w.fake.log, []);
});

test("the link of a deployed demo comes from Cloudflare, not from the form", async () => {
  const id = await w.live(await w.repo("linked", STATIC)), url = await w.url(id);
  signInAs(w.who.sally);
  assert.equal((await w.routes.demo.PATCH(w.req("/d", "PATCH", w.form({ title: "New title", url: "https://evil.example" })), ctx({ id }))).status, 200);
  assert.equal(await w.url(id), url);
});
