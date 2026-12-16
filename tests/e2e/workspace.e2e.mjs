/**
 * Walks the running app over HTTP as every kind of user, against a database filled by scripts/dev-seed.ts:
 *   BASE_URL=http://localhost:3100 DEV_SEED_PASSWORD=… node --test tests/e2e/workspace.e2e.mjs
 * It writes to that database, so it only accepts a server on this machine. Not part of `npm test` (it needs a server).
 */
import { strict as assert } from "node:assert";
import { before, test } from "node:test";

const base = process.env.BASE_URL ?? "http://localhost:3100";
const password = process.env.DEV_SEED_PASSWORD ?? "";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname)) throw new Error("e2e only runs against this machine.");
const run = Date.now().toString(36);
const cookies = {};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const cookieOf = (res) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

async function signIn(email, pass = password) {
  for (let i = 0; i < 8; i++) {
    const res = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ email, password: pass }) });
    if (res.status !== 429) return res;
    await pause(4000); // Better Auth limits sign-ins per IP
  }
  throw new Error("still rate limited");
}
/** {status, data} of one API call as `who` (null = signed out). */
async function call(who, method, path, body, origin = base) {
  const res = await fetch(base + path, {
    method, redirect: "manual",
    headers: { ...(who ? { Cookie: cookies[who] } : {}), ...(method === "GET" ? {} : { Origin: origin, "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
const expect = async (status, ...args) => { const r = await call(...args); assert.equal(r.status, status, `${args.slice(0, 3).join(" ")} → ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`); return r.data; };

before(async () => {
  for (const who of ["admin", "pm", "pm2", "member", "finance", "sales", "sales2"]) {
    const res = await signIn(`${who}@gameplan.example`);
    assert.equal(res.status, 200, `sign in ${who}`);
    cookies[who] = cookieOf(res);
  }
  const res = await fetch(`${base}/api/client/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ email: "client@northwind.example", password }) });
  assert.equal(res.status, 200);
  cookies.client = cookieOf(res);
});

test("signed-out visitors and portal clients reach no staff route", async () => {
  for (const who of [null, "client"]) for (const path of ["/api/admin/projects", "/api/admin/dashboard", "/api/admin/finance", "/api/admin/demos", "/api/admin/members", "/api/admin/projects/1", "/api/admin/projects/1/comments", "/api/admin/projects/1/finance", "/api/messages"]) await expect(401, who, "GET", path);
});

test("staff see only their projects, and finance only where granted", async () => {
  assert.equal((await expect(200, "admin", "GET", "/api/admin/projects?pageSize=1")).total >= 60, true);
  assert.equal((await expect(200, "member", "GET", "/api/admin/projects?pageSize=1")).total, 8);
  await expect(404, "member", "GET", "/api/admin/projects/40");
  await expect(404, "pm2", "GET", "/api/admin/projects/1");
  await expect(403, "member", "GET", "/api/admin/projects/1/finance");
  await expect(403, "pm", "GET", "/api/admin/projects/1/finance");
  await expect(200, "finance", "GET", "/api/admin/projects/5/finance");
  await expect(404, "finance", "GET", "/api/admin/projects/1/finance");
  await expect(403, "member", "GET", "/api/admin/finance");
  await expect(403, "pm", "GET", "/api/admin/demos");
  await expect(403, "pm", "POST", "/api/admin/projects/1/demos", { targets: [{ kind: "demo", id: 2 }] });
});

test("writes need edit rights and the same origin", async () => {
  await expect(403, "member", "PATCH", "/api/admin/projects/1", { title: "Nope" });
  await expect(403, "member", "POST", "/api/admin/projects/1/tasks", { title: "Nope" });
  await expect(403, "pm", "POST", "/api/admin/projects/1/tasks", { title: "Nope" }, "https://evil.example");
});

test("task lifecycle: created, moved, weighed and deleted, and progress follows the weights", async () => {
  const { id } = await expect(201, "pm", "POST", "/api/admin/projects", { title: `E2E ${run}`, clientName: "Acme", slug: `e2e-${run}`, startDate: "2026-12-01", dueDate: "2026-12-31" });
  const a = (await expect(201, "pm", "POST", `/api/admin/projects/${id}/tasks`, { title: "T1", weight: 2 })).id;
  const b = (await expect(201, "pm", "POST", `/api/admin/projects/${id}/tasks`, { title: "T2", weight: 5 })).id;
  await expect(200, "pm", "PATCH", `/api/admin/projects/${id}/tasks/${a}`, { status: "DONE" });
  let detail = await expect(200, "pm", "GET", `/api/admin/projects/${id}`);
  assert.equal(detail.project.progress, 29); // 2 of 7
  // an edit that doesn't mention the dates leaves them exactly as they were, whatever the server's time zone
  await expect(200, "pm", "PATCH", `/api/admin/projects/${id}`, { description: "edited" });
  detail = await expect(200, "pm", "GET", `/api/admin/projects/${id}`);
  assert.deepEqual([detail.project.start_date.slice(0, 10), detail.project.due_date.slice(0, 10)], ["2026-12-01", "2026-12-31"]);
  await expect(400, "pm", "PATCH", `/api/admin/projects/${id}/tasks/${b}`, { weight: 0 });
  await expect(200, "pm", "DELETE", `/api/admin/projects/${id}/tasks/${b}`);
  assert.equal((await expect(200, "pm", "GET", `/api/admin/projects/${id}`)).project.progress, 100);
});

test("an archived project is closed to everyone", async () => {
  const { id } = await expect(201, "admin", "POST", "/api/admin/projects", { title: `Archive ${run}`, clientName: "Acme", slug: `arch-${run}` });
  await expect(200, "admin", "DELETE", `/api/admin/projects/${id}`);
  for (const path of ["", "/comments", "/documents", "/finance", "/demos", "/contacts"]) await expect(404, "admin", "GET", `/api/admin/projects/${id}${path}`);
  await expect(404, "admin", "POST", `/api/admin/projects/${id}/comments`, { body: "late" });
  await expect(404, "admin", "POST", `/api/admin/projects/${id}/tasks`, { title: "late" });
  for (const who of ["pm", "member", "finance", null]) {
    await expect(who ? 403 : 401, who, "GET", "/api/admin/projects/archived");
    await expect(who ? 403 : 401, who, "POST", `/api/admin/projects/${id}/restore`);
  }
  await expect(403, "admin", "POST", `/api/admin/projects/${id}/restore`, undefined, "https://elsewhere.example");
  assert.ok((await expect(200, "admin", "GET", "/api/admin/projects/archived")).projects.some((p) => p.id === id));
  await expect(200, "admin", "POST", `/api/admin/projects/${id}/restore`);
  await expect(200, "admin", "GET", `/api/admin/projects/${id}`);
  await expect(200, "admin", "DELETE", `/api/admin/projects/${id}`);
});

test("a client reads and writes only on linked projects, and sees the newest of 600+ messages", async () => {
  await expect(404, "client", "POST", "/api/client/projects/3/comments", { body: "not mine" });
  const text = `Client message ${run}`;
  await expect(201, "client", "POST", "/api/client/projects/1/comments", { body: text });
  const page = await (await fetch(`${base}/en/client/projects/1?tab=discussion`, { headers: { Cookie: cookies.client } })).text();
  assert.ok(page.includes(text), "the newest message is on the client's page");
  // every earlier page, back to the first message, without a gap or a repeat
  const seen = new Set(); let cursor = null, pages = 0;
  do { const p = await expect(200, "client", "GET", `/api/client/projects/1/comments${cursor ? `?before=${encodeURIComponent(cursor)}` : ""}`); for (const c of p.comments) { assert.ok(!seen.has(c.id)); seen.add(c.id); } cursor = p.nextCursor; pages++; } while (cursor && pages < 50);
  assert.ok(seen.size > 600, `paged through ${seen.size} messages`);
  const staff = await expect(200, "pm", "GET", "/api/admin/projects/1/comments");
  assert.equal(staff.comments.at(-1).body, text);
  for (const secret of ["pm@gameplan.example", "value_minor", "collected_minor"]) assert.ok(!page.includes(secret), `portal page leaks ${secret}`);
});

test("a removed member loses access at once and can be added again without old projects", async () => {
  const email = `temp-${run}@gameplan.example`;
  const added = await expect(201, "admin", "POST", "/api/admin/members", { name: "Temp", email, role: "MEMBER" });
  await expect(200, "admin", "POST", "/api/admin/projects/2/members", { userId: added.member.id });
  cookies.temp = cookieOf(await signIn(email, added.password));
  await expect(200, "temp", "GET", "/api/admin/projects/2");
  await expect(200, "admin", "DELETE", `/api/admin/members/${added.member.id}`);
  const after = await call("temp", "GET", "/api/admin/projects/2");
  assert.ok([401, 403].includes(after.status), `removed member got ${after.status}`);
  const back = await expect(201, "admin", "POST", "/api/admin/members", { name: "Temp Again", email, role: "MEMBER" });
  assert.equal(back.member.id, added.member.id);
  assert.equal((await signIn(email, added.password)).status, 401, "the old password stays dead");
  cookies.temp = cookieOf(await signIn(email, back.password));
  await expect(404, "temp", "GET", "/api/admin/projects/2");
  await expect(409, "admin", "POST", "/api/admin/members", { name: "Twice", email, role: "MEMBER" });
});

test("every admin page renders for an admin", async () => {
  for (const path of ["/admin/dashboard", "/admin/projects", "/admin/projects?status=ACTIVE", "/admin/projects?overdue=1", "/admin/projects/1?tab=tasks", "/admin/projects/new", "/admin/finance", "/admin/intelligence", "/admin/demos", "/admin/settings", "/admin/notifications", "/admin"]) await expect(200, "admin", "GET", path);
});

test("wave 2: sales staff reach only their own demos, and none of the admin or finance areas", async () => {
  const { demos } = await expect(200, "sales", "GET", "/api/admin/demos");
  assert.ok(demos.length > 0 && demos.every((d) => d.owner?.name === "Sally Sales"));
  const other = (await expect(200, "sales2", "GET", "/api/admin/demos")).demos[0].id;
  for (const [method, path] of [["GET", `/api/admin/demos/${other}/convert`], ["POST", `/api/admin/demos/${other}/convert`], ["PATCH", `/api/admin/demos/${other}`], ["DELETE", `/api/admin/demos/${other}`], ["POST", `/api/admin/demos/${other}/guests`]]) await expect(404, "sales", method, path, method === "GET" || method === "DELETE" ? undefined : {});
  for (const path of ["/api/admin/members", "/api/messages"]) await expect(401, "sales", "GET", path);
  for (const path of ["/api/admin/finance", "/api/admin/staff"]) await expect(403, "sales", "GET", path);
  await expect(404, "sales", "GET", "/api/admin/projects/1");
  await expect(403, "sales", "POST", "/api/admin/projects", { title: "Side door", clientName: "X" });
  await expect(401, "sales", "POST", "/api/admin/demo-folders", { name: "Mine" });
  for (const who of ["pm", "finance", "member"]) await expect(403, who, "GET", "/api/admin/demos");
});

test("wave 2: a won demo becomes one project, the demo stays, and money is never sent to people without finance access", async () => {
  const demo = (await expect(200, "sales", "GET", "/api/admin/demos")).demos.find((d) => !d.converted);
  const path = `/api/admin/demos/${demo.id}/convert`;
  const options = await expect(200, "sales", "GET", path);
  assert.ok(options.staff.every((s) => !("email" in s)));
  const pm = options.staff.find((s) => s.name === "Petra Manager"), finance = options.staff.find((s) => s.name === "Finn Finance");
  const input = { title: `Won ${run}`, clientName: "Won client", newFolderName: `Won folder ${run}`, managerId: pm.id, memberIds: [finance.id] };
  await expect(403, "sales", "POST", path, input, "https://evil.example");
  const answers = await Promise.all(Array.from({ length: 6 }, () => call("sales", "POST", path, input)));
  assert.equal(new Set(answers.map((a) => a.data.projectId)).size, 1, JSON.stringify(answers));
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 200, 200, 200, 200, 201]);
  const id = answers[0].data.projectId, project = `/api/admin/projects/${id}`;
  const seen = await expect(200, "sales", "GET", project);
  assert.equal(seen.manager.name, "Petra Manager");
  assert.equal(seen.accepted_demo.title, demo.title);
  await expect(403, "sales", "PATCH", project, { title: "No" });
  for (const who of ["sales", "pm"]) await expect(403, who, "GET", `${project}/finance`);
  // the demo keeps working, says what it became, and can't be deleted
  const after = (await expect(200, "sales", "GET", "/api/admin/demos")).demos.find((d) => d.id === demo.id);
  assert.deepEqual([after.url, after.converted.projectId, after.converted.canOpen], [demo.url, id, true]);
  await expect(409, "admin", "DELETE", `/api/admin/demos/${demo.id}`);
  // money and delivery are separate
  await expect(200, "finance", "PATCH", `${project}/finance`, { valueMinor: "500000", collectedMinor: "100000", monthlyMinor: "20000", signatureDate: "2026-12-01" });
  const money = await expect(200, "finance", "GET", `${project}/finance`);
  assert.equal(money.contract_state, "NO_DOCUMENT");
  await expect(409, "pm", "PATCH", project, { status: "ACTIVE", expectedStatus: "REVIEW" });
  await expect(409, "pm", "PATCH", project, { status: "REVIEW" });
  for (const status of ["ACTIVE", "REVIEW", "COMPLETED"]) await expect(200, "pm", "PATCH", project, { status });
  assert.deepEqual((await expect(200, "finance", "GET", `${project}/finance`)).totals, money.totals);
  assert.ok(!JSON.stringify(await expect(200, "sales", "GET", project)).includes("500000"));
});
