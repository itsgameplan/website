import { strict as assert } from "node:assert";
import { after, before, beforeEach, test } from "node:test";
import { ctx, signInAs } from "./helpers/wave2";
import { DAY, from, installWave3, STATIC, type World } from "./helpers/wave3";

/** Guests of a demo folder: one login for every demo in it, following the folder as it changes. Through the real routes. */
let w: World;
let routes: { folder: typeof import("@/app/api/admin/demo-folders/[id]/route"); add: typeof import("@/app/api/admin/demo-folders/[id]/guests/route"); guest: typeof import("@/app/api/admin/demo-folder-guests/[id]/route") };
before(async () => {
  w = await installWave3();
  routes = { folder: await import("@/app/api/admin/demo-folders/[id]/route"), add: await import("@/app/api/admin/demo-folders/[id]/guests/route"), guest: await import("@/app/api/admin/demo-folder-guests/[id]/route") };
});
beforeEach(() => signInAs(w.who.boss));
after(() => w.close());

const folder = async (name: string) => (await (await import("@/lib/demo-folders")).createDemoFolder({ name })).id;
const demo = async (title: string, folderId: number | null, owner: string | null = null) =>
  String((await w.rows<{ id: string }>(`INSERT INTO demo(title,url,folder_id,owner_id) VALUES($1,$2,$3,$4) RETURNING id`, [title, `https://${title.toLowerCase()}.example/`, folderId, owner]))[0].id);
const move = async (id: string, folderId: number | null) => assert.equal((await w.answer(w.routes.demo.PATCH(w.req("/d", "PATCH", { folderId }), ctx({ id })))).status, 200);
const add = (folderId: number, email: string, startsAt = from(-DAY), endsAt = from(DAY), origin?: string) =>
  w.answer(routes.add.POST(w.req("/g", "POST", { name: "Gina", email, startsAt, endsAt }, origin), ctx({ id: String(folderId) })));
const patch = (id: number, body: Record<string, unknown>) => w.answer(routes.guest.PATCH(w.req("/g", "PATCH", body), ctx({ id: String(id) })));
const signIn = async (email: string, password: string) => {
  const r = await (await import("@/lib/demos")).guestAccess(email, password);
  return r.ok ? r.demos.map((d) => d.title).sort() : r.reason;
};

test("one login opens every demo in the folder, and follows demos in and out of it", async () => {
  const a = await folder("Acme"), other = await folder("Other");
  const one = await demo("One", a);
  await demo("Two", a); await demo("Elsewhere", other); const loose = await demo("Loose", null);
  const made = await add(a, "Gina@Acme.example");
  assert.equal(made.status, 201);
  assert.ok(!("password_hash" in made.body.guest));
  const { password } = made.body;
  assert.deepEqual(await signIn("gina@acme.EXAMPLE", password), ["One", "Two"]);
  assert.equal(await signIn("gina@acme.example", "wrong"), "invalid");
  await move(loose, a); await move(one, other);
  assert.deepEqual(await signIn("gina@acme.example", password), ["Loose", "Two"]);
  assert.equal((await w.archive(loose, true)).status, 200);
  assert.deepEqual(await signIn("gina@acme.example", password), ["Two"], "archived demos are closed");
  // the person's login for a single demo stays a separate one
  const single = await w.guest(one, "gina@acme.example");
  assert.deepEqual(await signIn("gina@acme.example", single.password), ["One"]);
  assert.deepEqual(await signIn("gina@acme.example", password), ["Two"]);
});

test("dates, a new password, removal and deleting the folder", async () => {
  const f = await folder("Windows");
  const d = await demo("Timed", f);
  const { body: { guest, password } } = await add(f, "t@t.example", from(DAY), from(2 * DAY));
  assert.equal(await signIn("t@t.example", password), "not-yet");
  assert.equal((await patch(guest.id, { startsAt: from(-DAY), endsAt: from(-1000) })).status, 200);
  assert.equal(await signIn("t@t.example", password), "expired");
  assert.equal((await patch(guest.id, { startsAt: from(DAY), endsAt: from(-DAY) })).status, 400);
  assert.equal((await patch(guest.id, {})).status, 400);
  await patch(guest.id, { startsAt: from(-DAY), endsAt: from(DAY) });
  const fresh = (await patch(guest.id, { resetPassword: true })).body.password;
  assert.equal(await signIn("t@t.example", password), "invalid");
  assert.deepEqual(await signIn("t@t.example", fresh), ["Timed"]);
  assert.equal((await add(f, "T@t.example")).status, 409);
  assert.equal((await add(f, "nope")).status, 400);
  assert.equal((await add(999999, "x@t.example")).status, 404);
  const second = (await add(f, "u@t.example")).body;
  assert.equal((await routes.guest.DELETE(w.req("/g", "DELETE"), ctx({ id: String(guest.id) }))).status, 200);
  assert.equal(await signIn("t@t.example", fresh), "invalid");
  assert.equal((await routes.folder.DELETE(w.req("/f", "DELETE"), ctx({ id: String(f) }))).status, 200);
  assert.equal(await signIn("u@t.example", second.password), "invalid");
  assert.equal(await w.count(`SELECT count(*) FROM demo WHERE id=$1 AND folder_id IS NULL`, [d]), 1);
});

test("only admins manage folder guests or see who they are; salespeople see how many", async () => {
  const f = await folder("Sales"), id = await demo("Sold", f, "sally");
  const { body: { guest } } = await add(f, "s@s.example");
  assert.equal((await add(f, "cross@s.example", undefined, undefined, "https://evil.example")).status, 403);
  for (const user of [w.who.sally, w.who.pm, w.who.dev, null]) {
    signInAs(user);
    assert.equal((await add(f, "x@s.example")).status, 401);
    assert.equal((await patch(guest.id, { resetPassword: true })).status, 401);
    assert.equal((await routes.guest.DELETE(w.req("/g", "DELETE"), ctx({ id: String(guest.id) }))).status, 401);
  }
  const { listDemoFolders } = await import("@/lib/demo-folders"), { conversionOptions } = await import("@/lib/demo-conversion");
  const seen = async (owner: string | null) => { const x = (await listDemoFolders(owner)).folders.find((y) => y.id === f)!; return [x.guestCount, x.guests.map((g) => g.email)]; };
  assert.deepEqual(await seen(null), [1, ["s@s.example"]]);
  assert.deepEqual(await seen("sally"), [1, []]);
  assert.deepEqual((await conversionOptions(id, w.who.boss)).guests, [{ name: "Gina", email: "s@s.example" }]);
  assert.deepEqual((await conversionOptions(id, w.who.sally)).guests, []);
});

test("a private deployed demo lets folder guests in and out with the folder", async () => {
  const f = await folder("Hosted"), id = await w.live(await w.repo("hosted", STATIC));
  signInAs(w.who.boss);
  const let_in = async () => {
    await w.work(); // only what was woken
    const rule = w.fake.access.get(String((await w.hosting(id)).access_app_id))!;
    return rule.policies.flatMap((p) => (p.decision === "allow" ? p.include.map((i) => i.email!.email) : [])).filter((e) => !e.endsWith("@gameplan.example")).sort();
  };
  const { body: { guest } } = await add(f, "h@h.example");
  assert.deepEqual(await let_in(), []);
  await move(id, f);
  assert.deepEqual(await let_in(), ["h@h.example"]);
  await move(id, null);
  assert.deepEqual(await let_in(), []);
  // filed from the edit form
  assert.equal((await w.routes.demo.PATCH(w.req("/d", "PATCH", w.form({ title: "Demo", folderId: f })), ctx({ id }))).status, 200);
  assert.deepEqual(await let_in(), ["h@h.example"]);
  await add(f, "later@h.example", from(DAY / 1440 * 5), from(DAY));
  assert.deepEqual(await let_in(), ["h@h.example"]);
  assert.ok(new Date(String((await w.hosting(id)).due_at)).getTime() - Date.now() <= DAY / 1440 * 5 + 1000, "the worker comes back when the next access starts");
  await patch(guest.id, { startsAt: from(-DAY), endsAt: from(-1000) });
  assert.deepEqual(await let_in(), []);
  await patch(guest.id, { startsAt: from(-DAY), endsAt: from(DAY) });
  assert.deepEqual(await let_in(), ["h@h.example"]);
  await routes.folder.DELETE(w.req("/f", "DELETE"), ctx({ id: String(f) }));
  assert.deepEqual(await let_in(), []);
});

test("a portal client sees the demos of their folder once, with the latest end", async () => {
  const f = await folder("Portal"), id = await demo("Shared", f);
  await w.guest(id, "c@c.example", from(-DAY), from(DAY));
  await add(f, "C@c.example", from(-DAY), from(9 * DAY));
  const { clientHome } = await import("@/lib/client-portal");
  const { demos } = await clientHome({ id: "0", name: "C", email: "c@c.example" } as unknown as Parameters<typeof clientHome>[0]);
  assert.deepEqual(demos.map((d) => d.title), ["Shared"]);
  assert.ok(new Date(demos[0].endsAt).getTime() > Date.now() + 8 * DAY);
});
