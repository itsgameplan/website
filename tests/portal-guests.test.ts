import { strict as assert } from "node:assert";
import { after, before, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { ctx, signInAs } from "./helpers/wave2";
import { DAY, from, installWave3, type World } from "./helpers/wave3";

/** Demo and folder guests in the client portal: what their session shows, and what ends it. */
let w: World;
let portal: typeof import("@/lib/client-portal");
before(async () => { w = await installWave3(); portal = await import("@/lib/client-portal"); });
beforeEach(() => signInAs(w.who.boss));
after(() => w.close());

const folder = async (name: string) => (await (await import("@/lib/demo-folders")).createDemoFolder({ name })).id;
const demo = async (title: string, folderId: number | null) =>
  String((await w.rows<{ id: string }>(`INSERT INTO demo(title,url,folder_id) VALUES($1,$2,$3) RETURNING id`, [title, `https://${title.toLowerCase()}.example/`, folderId]))[0].id);
const folderGuest = async (id: number, email: string) => {
  const { POST } = await import("@/app/api/admin/demo-folders/[id]/guests/route");
  const r = await w.answer(POST(w.req("/g", "POST", { name: "Gina", email, startsAt: from(-DAY), endsAt: from(DAY) }), ctx({ id: String(id) })));
  assert.equal(r.status, 201);
  return { id: Number(r.body.guest.id), password: r.body.password as string };
};
const patchGuest = async (id: number, body: Record<string, unknown>) => {
  const { PATCH } = await import("@/app/api/admin/demo-folder-guests/[id]/route");
  const r = await w.answer(PATCH(w.req("/g", "PATCH", body), ctx({ id: String(id) })));
  assert.equal(r.status, 200);
  return r.body;
};
/** Signs in through the public route; the session token from the cookie. */
const signIn = async (email: string, password: string) => {
  const { POST } = await import("@/app/api/client/login/route");
  const res = await POST(new NextRequest("http://localhost/api/client/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }));
  return { body: await res.json(), token: res.cookies.get(portal.CLIENT_COOKIE)?.value };
};
const home = async (token?: string) => {
  const viewer = await portal.sessionViewer(token);
  if (!viewer) return null;
  const h = await portal.portalHome(viewer);
  return { client: viewer.client, projects: h.projects.length, demos: h.demos.map((d) => d.title), folders: h.folders.map((f) => f.name) };
};

test("a folder guest sees the folder and its demos, and has no client account", async () => {
  const f = await folder("Acme"); await folder("Secret");
  await demo("One", f); const two = await demo("Two", f); await demo("Elsewhere", null);
  const guest = await folderGuest(f, "gina@acme.example");
  const { body, token } = await signIn("gina@acme.example", guest.password);
  assert.deepEqual(body, { ok: true }, "the sign-in answer carries no addresses");
  assert.deepEqual(await home(token), { client: null, projects: 0, demos: ["One", "Two"], folders: ["Acme"] });
  // the project routes know only client accounts
  assert.equal(await portal.sessionClient(token), null);
  // the folder stays when it is empty, and follows its demos
  await w.rows(`UPDATE demo SET folder_id=NULL WHERE id=$1`, [two]);
  assert.deepEqual((await home(token))!.demos, ["One"]);
  // only a hash of the token is kept
  assert.equal(await w.count(`SELECT count(*) FROM demo_guest_session WHERE token_hash=$1`, [token]), 0);
  await portal.endSession(token);
  assert.equal(await home(token), null);
});

test("a guest of one demo sees that demo only, and not which folder it is in", async () => {
  const f = await folder("Private name");
  const one = await demo("Solo", f); await demo("Neighbour", f);
  const guest = await w.guest(one, "solo@x.example");
  const { token } = await signIn("solo@x.example", guest.password);
  assert.deepEqual(await home(token), { client: null, projects: 0, demos: ["Solo"], folders: [] });
  const viewer = (await portal.sessionViewer(token))!;
  assert.equal((await portal.grantedDemos(viewer.grants)).demos[0].folderId, null);
});

test("a login opens only what it is for, even with the same email", async () => {
  const f = await folder("Shared mail");
  await demo("Inside", f); const loose = await demo("Outside", null);
  const guest = await folderGuest(f, "both@x.example"), single = await w.guest(loose, "both@x.example");
  assert.deepEqual((await home((await signIn("both@x.example", guest.password)).token))!.demos, ["Inside"]);
  assert.deepEqual((await home((await signIn("both@x.example", single.password)).token))!.demos, ["Outside"]);
});

test("new dates, a new password and removal end a guest's session", async () => {
  const f = await folder("Ends"); await demo("Timed", f);
  const guest = await folderGuest(f, "t@t.example");
  const first = (await signIn("t@t.example", guest.password)).token;
  await patchGuest(guest.id, { startsAt: from(-2 * DAY), endsAt: from(-1000) });
  assert.equal(await home(first), null);
  await patchGuest(guest.id, { startsAt: from(-DAY), endsAt: from(DAY) });
  assert.ok(await home(first));
  const { password } = await patchGuest(guest.id, { resetPassword: true });
  assert.equal(await home(first), null, "the old password's session");
  const second = (await signIn("t@t.example", password)).token;
  assert.ok(await home(second));
  await w.rows(`DELETE FROM demo_folder_guest WHERE id=$1`, [guest.id]);
  assert.equal(await home(second), null);
  assert.equal(await w.count(`SELECT count(*) FROM demo_guest_session s WHERE folder_guest_id=$1`, [guest.id]), 0);
});
