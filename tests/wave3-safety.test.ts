import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { KEY_MARKS, MARK } from "./helpers/fake-providers";
import { ctx, signInAs } from "./helpers/wave2";
import { installWave3, MINUTE, STATIC, type World } from "./helpers/wave3";
import type { AppUser } from "@/lib/permissions";

/** Wave 3: what must never happen: changing GitHub, showing a credential, or letting the wrong person in. */
let w: World;
const printed: string[] = [];
const original = { ...console };
before(async () => {
  for (const level of ["log", "info", "warn", "error", "debug"] as const) console[level] = (...args: unknown[]) => { printed.push(args.map((a) => (a instanceof Error ? `${a.stack} ${JSON.stringify(a)}` : typeof a === "string" ? a : JSON.stringify(a))).join(" ")); };
  w = await installWave3({ connect: false });
});
after(async () => { Object.assign(console, original); signInAs(null); await w.close(); });

test("21 and 24: a demo's whole life, with every provider failing on the way, changes nothing at GitHub and shows no credential", async () => {
  const seen: unknown[] = [], see = <T,>(x: T) => { seen.push(x); return x; };
  const everything = async () => {
    signInAs(w.who.boss);
    see((await w.settings()).body); see((await w.settings({ action: "accounts" })).body);
    signInAs(w.who.sally);
    see((await w.answer(w.routes.demos.GET(w.req("/d")))).body); see((await w.answer(w.routes.status.GET(w.req("/s")))).body); see((await w.answer(w.routes.repositories.GET(w.req("/r")))).body);
  };
  // each provider answers with its own text, which holds our account and worse
  for (const status of [401, 403, 404, 400, 500, 429]) {
    w.fake.fail(/api\.(github|cloudflare)\.com/, { status }, 100);
    for (const body of [{ action: "accounts" }, { action: "connect", account: w.account }, { action: "check-cloudflare" }]) see((await w.settings(body)).body);
    w.fake.healthy();
  }
  await w.settings({ action: "connect", account: w.account }); await w.settings({ action: "check-cloudflare" });
  const key = process.env.GITHUB_APP_PRIVATE_KEY;
  process.env.GITHUB_APP_PRIVATE_KEY = Buffer.from(`-----BEGIN ${MARK}`).toString("base64");
  const unreadable = see(await w.settings({ action: "refresh" }));
  process.env.GITHUB_APP_PRIVATE_KEY = key;
  assert.match(unreadable.body.error, /private key can't be read/);
  await w.settings({ action: "refresh" });

  const repo = await w.repo("life", STATIC), id = await w.demo(repo, { title: "Life" });
  for (const status of [401, 400, 500]) {
    w.fake.fail(/api\.cloudflare\.com/, { status }); await w.work(id);
    see(await w.view(id));
    w.fake.fail(/api\.github\.com/, { status }, 5); see((await w.inspect(w.who.sally, { id: String(repo.id) })).body); see((await w.post(w.who.sally, { repositoryId: repo.id })).body);
    w.fake.healthy();
  }
  await w.settings({ action: "refresh" });
  see((await w.act(id, "deploy", w.who.sally)).body); await w.work(id); await w.finish(id); assert.equal((await w.view(id)).label, "Live");
  await everything();
  signInAs(w.who.sally);
  see((await w.answer(w.routes.hosting.GET(w.req("/h"), ctx({ id })))).body); see((await w.answer(w.routes.status.GET(w.req(`/s?ids=${id}`)))).body);
  w.fake.push(repo, "main", STATIC, "Two"); await w.work(id); await w.finish(id, "failure");
  await w.configure(id, { branch: "main", buildCommand: "npm run b" }); await w.work(id); await w.finish(id);
  for (const action of ["disconnect", "reconnect", "unpublish", "publish"]) { see((await w.act(id, action)).body); await w.work(id); }
  see((await w.convert(id, w.who.sally)).body);
  await w.deliver("push", w.pushEvent(repo, "main", "c".repeat(40)));
  await w.act(id, "delete", w.who.boss, "Life"); w.fake.fail(/DELETE/, { status: 403 }); await w.work(); see(await w.view(id)); await w.work(id);
  assert.equal((await w.hosting(id)).state, "DELETED");
  see((await w.settings({ action: "disconnect" })).body); await everything();

  // 21: reading, and asking for a token that can only read
  const github = w.fake.log.filter((c) => c.to === "github"), writes = github.filter((c) => c.method !== "GET");
  assert.ok(github.length > 30 && writes.length > 0);
  for (const c of writes) assert.deepEqual([c.method, /^\/app\/installations\/\d+\/access_tokens$/.test(c.path), c.body], ["POST", true, { permissions: { contents: "read", metadata: "read" } }]);
  for (const c of w.fake.log.filter((x) => /\/pages\/projects(\/[\w-]+)?$/.test(x.path) && (x.method === "POST" || x.method === "PATCH"))) assert.equal((c.body as { source: { config: { pr_comments_enabled: boolean } } }).source.config.pr_comments_enabled, false, "Cloudflare writes no comments on pull requests");

  // 24: answers, every table (notifications, checks, errors), and what was printed
  const tables = (await w.rows<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'`)).map((r) => r.t);
  assert.ok(tables.includes("hosting_check") && tables.includes("project_notification"));
  for (const t of tables) see(await w.rows(`SELECT * FROM "${t}"`));
  const text = JSON.stringify(seen), logged = printed.join("\n");
  for (const secret of [MARK, ...KEY_MARKS, "ghs_", "BEGIN PRIVATE"]) { assert.ok(!text.includes(secret), `${secret} in an answer or a row`); assert.ok(!logged.includes(secret), `${secret} was printed`); }
  await w.settings({ action: "connect", account: w.account });
});

type Call = (origin?: string) => Promise<Response>;
test("every new route: who may use it, and never from another site", async () => {
  const repo = await w.repo("rights", STATIC), id = await w.live(repo, { title: "Rights" }), c = ctx({ id }), r = w.routes;
  const before = async () => JSON.stringify([await w.hosting(id), await w.rows(`SELECT * FROM demo ORDER BY id`), await w.rows(`SELECT id,available,demo_allowed,archived,name FROM github_repository ORDER BY id`), await w.rows(`SELECT * FROM github_installation ORDER BY id`)]);
  // expected status for: admin, owner, sales (own demo), other sales, PM, finance, member, signed out
  const admins = [200, 200, 403, 403, 403, 403, 403, 401], demos = [200, 200, 200, 200, 403, 403, 403, 401], one = [200, 200, 200, 404, 403, 403, 403, 401];
  const people: (AppUser | null)[] = [w.who.boss, w.who.owner, w.who.sally, w.who.sam, w.who.pm, w.who.fin, w.who.dev, null];
  const reads: [string, Call, number[]][] = [
    ["settings", (o) => r.settings.GET(w.req("/s", "GET", undefined, o)), admins], ["options", (o) => r.status.GET(w.req("/o", "GET", undefined, o)), demos], ["status", (o) => r.status.GET(w.req(`/o?ids=${id}`, "GET", undefined, o)), demos],
    ["repositories", (o) => r.repositories.GET(w.req("/r", "GET", undefined, o)), demos], ["one repository", (o) => r.repositories.GET(w.req(`/r?id=${repo.id}`, "GET", undefined, o)), demos], ["history", (o) => r.hosting.GET(w.req("/h", "GET", undefined, o), c), one],
  ];
  // writes that are refused for their content (400 or 409) when the person is right, so nothing changes
  const writes: [string, Call, number[]][] = [
    ["settings", (o) => r.settings.POST(w.req("/s", "POST", { action: "none" }, o)), admins.map((s) => (s === 200 ? 400 : s))],
    ["action", (o) => r.hosting.POST(w.req("/h", "POST", { action: "none" }, o), c), one.map((s) => (s === 200 ? 400 : s))],
    ["build settings", (o) => r.hosting.PATCH(w.req("/h", "PATCH", { buildCommand: "a\nb" }, o), c), [400, 400, 403, 404, 403, 403, 403, 401]],
    ["new demo", (o) => r.demos.POST(w.req("/d", "POST", w.form({ source: "github", title: "T", requestKey: "x" }), o)), demos.map((s) => (s === 200 ? 400 : s))],
    ["delete", (o) => r.demo.DELETE(w.req("/d", "DELETE", undefined, o), c), one.map((s) => (s === 200 ? 409 : s))],
  ];
  const was = await before();
  for (const [what, call, expected] of [...reads, ...writes]) {
    const got: number[] = [];
    for (const person of people) { signInAs(person); got.push((await call()).status); }
    assert.deepEqual(got, expected, what);
  }
  writes.push(["archive", (o) => r.archive.POST(w.req("/a", "POST", { archived: true }, o), c), []], ["deploy", (o) => r.hosting.POST(w.req("/h", "POST", { action: "deploy" }, o), c), []], ["disconnect GitHub", (o) => r.settings.POST(w.req("/s", "POST", { action: "disconnect" }, o)), []]);
  signInAs(w.who.boss);
  for (const origin of ["https://evil.example", "null", "http://localhost:3000.evil.example"]) for (const [what, call] of writes) assert.equal((await call(origin)).status, 403, `${what} from ${origin}`);
  for (const [person, code] of [[w.who.sam, 404], [w.who.pm, 403], [w.who.fin, 403], [w.who.dev, 403], [null, 401]] as const) { signInAs(person); assert.equal((await r.archive.POST(w.req("/a", "POST", {}), c)).status, code); }
  // a salesperson whose account was closed
  await w.db.pool.query(`UPDATE app_user_role SET disabled_at=now() WHERE user_id='sally'`);
  assert.equal((await w.act(id, "deploy", w.who.sally)).status, 403);
  await w.db.pool.query(`UPDATE app_user_role SET disabled_at=NULL WHERE user_id='sally'`);
  for (const bad of ["0", "x", "999999", "1; DROP"]) { signInAs(w.who.boss); assert.equal((await r.hosting.GET(w.req("/h"), ctx({ id: bad }))).status, 404); }
  assert.equal(await before(), was, "nothing changed");
});

test("the status of a demo that waits for a stopped worker says so", async () => {
  const id = await w.demo(await w.repo("slow", STATIC));
  await w.db.pool.query(`UPDATE demo_hosting SET due_at=now()-$2::float8*interval '1 millisecond' WHERE demo_id=$1`, [id, 3 * MINUTE]);
  assert.deepEqual([(await w.view(id)).stalled, (await w.view(id)).key], [true, "working"]);
  assert.match((await w.view(id)).note!, /background worker/);
  await w.work();
});
