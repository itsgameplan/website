import { strict as assert } from "node:assert";
import { after, before, beforeEach, test } from "node:test";
import { ctx, signInAs } from "./helpers/wave2";
import { DAY, from, installWave3, MINUTE, pkg, STATIC, type World } from "./helpers/wave3";

/** Wave 3: who can open a deployed demo. The fake answers as Cloudflare Access would, for every address of the site. */
let w: World;
before(async () => { w = await installWave3(); });
beforeEach(() => signInAs(null));
after(() => w.close());
const SERVER = { "package.json": pkg({ scripts: { build: "x" }, dependencies: { next: "16" }, devDependencies: { "@opennextjs/cloudflare": "1" } }), "wrangler.jsonc": "{}" };
const STAFF = ["boss@gameplan.example", "owner@gameplan.example", "sally@gameplan.example"];
const rule = async (id: string) => w.fake.access.get(String((await w.hosting(id)).access_app_id))!;
const list = async (id: string) => (await rule(id)).policies.flatMap((p) => (p.decision === "allow" ? p.include.map((i) => i.email!.email) : [])).sort();
const host = async (id: string) => String((await w.hosting(id)).host);
const dueIn = async (id: string) => new Date(String((await w.hosting(id)).due_at)).getTime() - Date.now();

test("25 the Access list follows each guest's window, and removal or expiry ends open visits", async () => {
  const id = await w.live(await w.repo("guests", STATIC));
  assert.deepEqual(await list(id), STAFF, "admins and the salesperson who looks after it, not other staff");
  const now = await w.guest(id, "Now@guest.example"), soon = await w.guest(id, "soon@guest.example", from(10 * MINUTE), from(DAY));
  await w.work();
  assert.deepEqual(await list(id), ["boss@gameplan.example", "now@guest.example", "owner@gameplan.example", "sally@gameplan.example"]);
  assert.ok(await dueIn(id) <= 10 * MINUTE + 1000, "the worker comes back when the next guest's access starts");
  let revoked = (await rule(id)).revoked;

  await w.db.pool.query(`UPDATE demo_guest SET starts_at=now()-interval '1 second' WHERE id=$1`, [soon.id]);
  await w.work(id);
  assert.ok((await list(id)).includes("soon@guest.example"));
  assert.equal((await rule(id)).revoked, revoked, "adding somebody throws nobody out");
  // expiry
  await w.db.pool.query(`UPDATE demo_guest SET ends_at=now() WHERE id=$1`, [soon.id]);
  await w.work(id);
  assert.ok(!(await list(id)).includes("soon@guest.example"));
  assert.equal((await rule(id)).revoked, ++revoked);
  // removal, through the route
  signInAs(w.who.sally);
  assert.equal((await w.routes.guest.DELETE(w.req("/g", "DELETE"), ctx({ id: now.id }))).status, 200);
  await w.work();
  assert.deepEqual([await list(id), (await rule(id)).revoked], [STAFF, revoked + 1]);
  // given to another salesperson
  signInAs(w.who.boss);
  assert.equal((await w.routes.demo.PATCH(w.req("/d", "PATCH", w.form({ title: "Demo", ownerId: "sam" })), ctx({ id }))).status, 200);
  await w.work();
  assert.deepEqual(await list(id), ["boss@gameplan.example", "owner@gameplan.example", "sam@gameplan.example"]);
});

test("25b a list that was sent but not confirmed, or visits that could not be ended, are done again", async () => {
  const id = await w.live(await w.repo("again", STATIC)), g = await w.guest(id, "g@again.example");
  await w.work();
  const { removeGuest } = await import("@/lib/demos"), revoked = (await rule(id)).revoked;
  await removeGuest(Number(g.id));
  w.fake.fail(/POST .*revoke_tokens$/, { status: 500 });
  await w.work();
  assert.equal((await rule(id)).revoked, revoked);
  await w.work(id);
  assert.deepEqual([(await rule(id)).revoked, await list(id)], [revoked + 1, STAFF]);
});

test("25c a guest's access ends on time also when something else is wrong with the demo", async () => {
  const repo = await w.repo("trouble", STATIC), id = await w.live(repo, {}, w.who.boss);
  await w.guest(id, "short@guest.example", from(-DAY), from(5 * MINUTE)); await w.work();
  w.fake.fail(/PATCH .*\/pages\/projects\//, { status: 400 }, 100); // e.g. Cloudflare's own GitHub app was removed
  await w.configure(id, { buildCommand: "npm run other" }); await w.work();
  assert.ok((await w.view(id)).problem);
  assert.ok(await dueIn(id) <= 5 * MINUTE + 1000, `access ends in 5 minutes, the next look is in ${Math.round(await dueIn(id) / MINUTE)}`);
});

test("25d archived and unpublished demos are closed to everybody, everywhere, and can come back", async () => {
  const { guestAccess } = await import("@/lib/demos");
  for (const close of ["archive", "unpublish"]) {
    const id = await w.live(await w.repo(close, STATIC)), email = `g@${close}.example`, { password } = await w.guest(id, email);
    await w.work();
    assert.equal((await guestAccess(email, password)).ok, true);
    const revoked = (await rule(id)).revoked;
    if (close === "archive") await w.archive(id, true, w.who.sally); else await w.act(id, "unpublish", w.who.sally);
    assert.equal((await guestAccess(email, password)).ok, false, "our own page closes at once");
    await w.work();
    for (const who of [email, ...STAFF]) assert.equal(w.fake.admits(await host(id), who), false, who);
    assert.equal((await rule(id)).revoked, revoked + 1);
    assert.equal((await w.view(id)).label, close === "archive" ? "Archived" : "Unpublished");
    if (close === "archive") assert.equal((await w.act(id, "deploy")).status, 409);
    if (close === "archive") await w.archive(id, false, w.who.sally); else await w.act(id, "publish", w.who.sally);
    await w.work();
    assert.equal(w.fake.admits(await host(id), email), true);
    assert.equal((await guestAccess(email, password)).ok, true);
  }
});

test("25e the client portal doesn't offer a guest a demo that is archived, unpublished or not online yet", async () => {
  const { clientHome } = await import("@/lib/client-portal"), repo = await w.repo("portal", STATIC);
  const shown = async (email: string) => (await clientHome({ id: "0", name: "G", email } as never)).demos.length;
  const archived = await w.live(repo), off = await w.live(repo), never = await w.demo(repo);
  for (const id of [archived, off, never]) await w.guest(id, `p${id}@portal.example`);
  assert.equal(await shown(`p${archived}@portal.example`), 1);
  await w.archive(archived, true); await w.act(off, "unpublish"); await w.work();
  assert.deepEqual([await shown(`p${archived}@portal.example`), await shown(`p${off}@portal.example`), await shown(`p${never}@portal.example`)], [0, 0, 0]);
});

test("25f the rule is there before the first build, and covers old versions and other addresses", async () => {
  for (const [name, files] of [["cover", STATIC], ["cover-server", SERVER]] as const) {
    const repo = await w.repo(name, files);
    w.fake.log.length = 0;
    const id = await w.live(repo), at = (re: RegExp) => w.fake.log.findIndex((c) => c.method === "POST" && re.test(c.path));
    assert.ok(at(/\/access\/apps$/) >= 0 && at(/\/access\/apps$/) < at(/\/(deployments|builds)$/));
    const h = await host(id), others = name === "cover" ? [`0a1b2c3d.${h}`, `main.${h}`] : [`0a1b2c3d-${h}`, `main-${h}`];
    for (const address of [h, ...others]) assert.equal(w.fake.admits(address, "stranger@example.com"), false, address);
  }
});

test("25g an address that opens without signing in is reported, never called private", async () => {
  for (const which of ["main", "old version"]) {
    const id = await w.live(await w.repo(`leak-${which.replace(" ", "-")}`, STATIC)), [d] = await w.deployments(id), open = which === "main" ? await host(id) : new URL(String(d.url)).hostname;
    assert.equal((await w.view(id)).exposed, false);
    w.fake.leaky.add(open);
    await w.work(id); await w.work(id);
    const v = await w.view(id);
    assert.deepEqual([v.label, v.key, v.exposed], ["Not private", "failed", true], which);
    assert.deepEqual((await w.notices("DEMO_EXPOSED", id)).map((x) => x.user_id), ["boss", "owner", "sally"], "every admin, once");
    w.fake.leaky.delete(open);
    await w.work(id);
    assert.equal((await w.view(id)).label, "Live");
  }
});

test("25h a site that gets another address after it was made again is private there too", async () => {
  const id = await w.live(await w.repo("moved", STATIC)), name = String((await w.hosting(id)).resource_name);
  w.fake.pages.delete(name); w.fake.builds.splice(0, w.fake.builds.length, ...w.fake.builds.filter((b) => b.name !== name));
  await w.work(id);
  w.fake.options.subdomainSuffix = "-4kz"; // Cloudflare adds letters when an address is still taken
  try {
    await w.act(id, "deploy"); await w.work();
    assert.equal(await host(id), `${name}-4kz.pages.dev`);
    assert.equal(w.fake.admits(await host(id), "stranger@example.com"), false, "nothing is built before its address is private");
  } finally { w.fake.options.subdomainSuffix = ""; }
});

test("25i only an admin can make a demo public; private again closes it", async () => {
  const repo = await w.repo("public", STATIC), id = await w.live(repo);
  assert.equal((await w.post(w.who.sally, { repositoryId: repo.id, visibility: "PUBLIC" })).status, 403);
  assert.equal((await w.configure(id, { visibility: "PUBLIC" }, w.who.sally)).status, 403);
  await w.work();
  assert.equal(w.fake.admits(await host(id), "stranger@example.com"), false);
  const app = String((await w.hosting(id)).access_app_id);
  assert.equal((await w.configure(id, { visibility: "PUBLIC" })).status, 202);
  await w.work();
  assert.deepEqual([w.fake.admits(await host(id), "stranger@example.com"), w.fake.access.has(app), (await w.view(id)).exposed], ["anybody", false, false]);
  assert.equal((await w.deployments(id)).length, 1, "privacy alone starts no build");
  await w.archive(id, true); await w.work();
  assert.equal(w.fake.admits(await host(id), "stranger@example.com"), false, "archived closes a public demo too");
  await w.archive(id, false); await w.configure(id, { visibility: "PRIVATE" }); await w.work();
  assert.deepEqual([w.fake.admits(await host(id), "stranger@example.com"), await list(id)], [false, STAFF]);
});

test("25j without one-time codes in Access a private demo is not made at all", async () => {
  const repo = await w.repo("nopin", STATIC);
  w.fake.options.pin = false;
  await w.settings({ action: "check-cloudflare" });
  const refused = await w.post(w.who.sally, { repositoryId: repo.id });
  w.fake.options.pin = true;
  await w.settings({ action: "check-cloudflare" });
  assert.equal(refused.status, 409); assert.match(refused.body.error, /Cloudflare Access/);
});
