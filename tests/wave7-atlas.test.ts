import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { NextRequest } from "next/server";
import { FORM_TABLE } from "./helpers/communication";
import { enableAll, addUser } from "./helpers/seed";
import { ctx, signInAs } from "./helpers/wave2";
import { installWave3, ORIGIN, STATIC, type Row, type World } from "./helpers/wave3";
import type { AppUser } from "@/lib/permissions";

/**
 * Wave 7A: one invented customer, "Atlas Manufacturing", followed from the sales demo to the archived project, through the
 * real route handlers, services and workers. GitHub, Cloudflare and the AI are stand-ins. The stages build on each other.
 */
let w: World, repository: Awaited<ReturnType<World["repo"]>>, pid = "", demoId = "", client = "", cookie = "", outsider: AppUser, appId = "";
let R: Record<string, Record<string, (r: never, c: never) => Promise<Response>>>;

/** One request to a project's route as `user`. */
async function call(user: AppUser | null, route: string, method: string, body?: unknown, params: Record<string, string> = {}, query = "") {
  signInAs(user);
  const r = await R[route][method](new NextRequest(`${ORIGIN}/api/x${query}`, { method, headers: { host: "localhost:3000", origin: ORIGIN, "content-type": "application/json", cookie: `gp_client=${cookie}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }) as never, ctx({ id: pid, ...params }) as never);
  return { status: r.status, body: await r.json().catch(() => null) };
}
const ok = async (status: number, ...a: Parameters<typeof call>) => { const r = await call(...a); assert.equal(r.status, status, `${a[1]} ${a[2]}: ${JSON.stringify(r.body)}`); return r.body; };
const tasks = () => w.rows<{ id: string; title: string; weight: number; status: string; assignee_id: string | null }>(`SELECT * FROM project_task WHERE project_id=$1 ORDER BY id`, [pid]);
const task = async (start: string) => { const t = (await tasks()).find((x) => x.title.startsWith(start)); assert.ok(t, start); return t; };
const set = async (start: string, change: Row, user = w.who.pm, status = 200) => ok(status, user, "task", "PATCH", change, { taskId: String((await task(start)).id) });

/** The progress every screen shows; they must agree. */
async function progress() {
  const read = await import("@/lib/workspace-read"), portal = await import("@/lib/client-portal"), scope = { userId: "pm", admin: false };
  const detail = await read.getProject(pid), list = await read.listProjects(scope, new URLSearchParams()), dash = await read.dashboardData(scope);
  const session = { id: client, name: "Adam Atlas", email: "adam@atlas.example" };
  const all = {
    workspace: detail.project.progress, list: list.projects.find((p) => String(p.id) === pid)!.progress, dashboard: dash.summary.overall_progress,
    portalList: (await portal.clientProjects(session)).find((p) => String(p.id) === pid)!.progress, portal: (await portal.clientProject(session, pid)).project.progress,
  };
  assert.equal(new Set(Object.values(all)).size, 1, JSON.stringify(all));
  return all.workspace;
}

const WEIGHTS = [10, 10, 10, 10, 10, 10, 5, 5, 10, 10, 5, 5];
const TITLES = ["Set up the staging environment", "Build the customer sign-in page", "Create the ticket database", "Import the product catalogue", "Connect the assistant to the knowledge base", "Write the assistant's answer rules", "Add the hand-over to a person", "Measure the quality of answers", "Design the support dashboard", "Build the support dashboard", "Train the support team", "Launch on the customer's domain"];
const plan = (revision = 1, change: (p: { tasks: Row[]; deliverables: Row[] }) => void = () => {}) => {
  const t = (i: number) => ({ key: `T${i + 1}`, milestoneKey: `M${1 + Math.floor(i / 4)}`, title: TITLES[i], description: `${TITLES[i]} for Atlas.`, priority: "NORMAL", weight: WEIGHTS[i], ownerRole: null, dueAt: null, dependsOn: i % 4 ? [`T${i}`] : [], acceptanceCriteria: ["Checked by the client"], sourceRefs: ["S1"], basis: "EXPLICIT" });
  const p = {
    schemaVersion: "1.0", planKey: "atlas", revision, project: { title: "Atlas Customer Support Platform", objective: "Answer customers with an AI assistant." }, sources: [{ key: "S1", title: "Signed proposal" }],
    scope: { approved: ["Customer login button and sign-in on mobile and desktop browsers", "AI support assistant", "Support dashboard"], excluded: ["Native mobile application"] },
    deliverables: [{ key: "D1", title: "Support platform", taskKeys: WEIGHTS.map((_, i) => `T${i + 1}`), sourceRefs: ["S1"] }] as Row[],
    milestones: ["Foundation", "Assistant", "Dashboard and launch"].map((title, i) => ({ key: `M${i + 1}`, title, description: title, objective: title, dueDate: null, acceptanceCriteria: ["Accepted by Atlas"], sourceRefs: ["S1"] })),
    tasks: WEIGHTS.map((_, i) => t(i)) as Row[], openQuestions: [], conflicts: [], ai: { enabled: true, complexity: "HIGH", reason: "Support assistant", budgets: null, intents: ["order_status"] },
  };
  change(p); return p;
};
const sendPlan = (p: unknown) => call(w.who.pm, "plans", "POST", { text: JSON.stringify(p) });
const openPlan = (planId: string) => ok(200, w.who.pm, "plan", "GET", undefined, { planId });
const approvePlan = async (planId: string) => { const seen = await openPlan(planId); return call(w.who.pm, "planAction", "POST", { version: seen.version, basis: seen.state?.basis }, { planId, action: "approve" }); };

before(async () => {
  w = await installWave3(); enableAll(); process.env.AI_AUTO_TASKS_ENABLED = "true"; process.env.INTELLIGENCE_AI_PROVIDER = "mock";
  await w.db.pool.query(FORM_TABLE);
  outsider = await addUser(w.db.pool, "outsider", "PROJECT_MANAGER");
  R = {
    project: await import(`@/app/api/admin/projects/[id]/route`), members: await import(`@/app/api/admin/projects/[id]/members/route`), folder: await import(`@/app/api/admin/projects/[id]/folder/route`), finance: await import(`@/app/api/admin/projects/[id]/finance/route`),
    tasks: await import(`@/app/api/admin/projects/[id]/tasks/route`), task: await import(`@/app/api/admin/projects/[id]/tasks/[taskId]/route`), plans: await import(`@/app/api/admin/projects/[id]/plans/route`), plan: await import(`@/app/api/admin/projects/[id]/plans/[planId]/route`), planAction: await import(`@/app/api/admin/projects/[id]/plans/[planId]/[action]/route`),
    contacts: await import(`@/app/api/admin/projects/[id]/contacts/route`), portal: await import(`@/app/api/admin/projects/[id]/portal/route`), comments: await import(`@/app/api/client/projects/[id]/comments/route`), automation: await import(`@/app/api/admin/intelligence/projects/[id]/automation/route`),
    suggestion: await import(`@/app/api/admin/intelligence/suggestions/[id]/route`), ai: await import(`@/app/api/admin/projects/[id]/ai/route`), deployments: await import(`@/app/api/admin/projects/[id]/ai/deployments/route`), keys: await import(`@/app/api/admin/projects/[id]/ai/deployments/[deployment]/keys/route`), analytics: await import(`@/app/api/admin/projects/[id]/ai/analytics/route`),
    restore: await import(`@/app/api/admin/projects/[id]/restore/route`),
  } as never;
});
after(async () => { await w.close(); });

test("stage 1, sales: a salesperson deploys a demo from an approved repository, in a folder, for a guest", async () => {
  const { sally, boss } = w.who, refused = await w.repo("private-tools", STATIC, { approve: false });
  repository = await w.repo("atlas-demo", STATIC);
  assert.notEqual((await w.post(sally, { repositoryId: refused.id, title: "No" })).status, 201, "a repository nobody approved");
  const folder = (await w.rows<{ id: string }>(`INSERT INTO demo_folder(name) VALUES('Manufacturing') RETURNING id`))[0].id;
  demoId = await w.live(repository, { title: "Atlas assistant" }, sally);
  // folders belong to the admins: a salesperson may only use one that already holds a demo of theirs
  for (const [user, status] of [[sally, 404], [boss, 200]] as const) { signInAs(user); assert.equal((await w.answer(w.routes.demo.PATCH(w.req("/d", "PATCH", w.form({ title: "Atlas assistant", folderId: folder })), ctx({ id: demoId })))).status, status, user.id); }
  assert.equal(String((await w.rows(`SELECT folder_id FROM demo WHERE id=$1`, [demoId]))[0].folder_id), String(folder));
  assert.match(await w.url(demoId), /^https:\/\//);
  const g = await w.guest(demoId, "adam@atlas.example");
  assert.ok(g.password.length >= 10);
  signInAs(w.who.sam); assert.equal((await w.answer(w.routes.demo.PATCH(w.req("/d", "PATCH", w.form({ title: "Mine" })), ctx({ id: demoId })))).status, 404, "another salesperson");
});

test("stage 2, update: a new commit goes live once, a failed build leaves the working version", async () => {
  const repo = repository, first = (await w.view(demoId)).live!, sha = w.fake.push(repo, "main"), id = randomUUID();
  assert.ok((await w.deliver("push", w.pushEvent(repo, "main", sha), { id })) < 300);
  await w.deliver("push", w.pushEvent(repo, "main", sha), { id }); await w.deliver("push", w.pushEvent(repo, "main", sha));
  await w.work(); await w.finish(demoId);
  const second = (await w.view(demoId)).live!;
  assert.notEqual(second.id, first.id); assert.equal((await w.deployments(demoId)).length, 2, "one deployment for one commit");
  const broken = w.fake.push(repo, "main");
  await w.deliver("push", w.pushEvent(repo, "main", broken)); await w.work(); await w.finish(demoId, "failure");
  const now = await w.view(demoId);
  assert.equal(now.live!.id, second.id, "the last working version stays"); assert.equal((await w.deployments(demoId)).at(-1)!.status, "FAILED");
});

test("stage 3, deal: converting gives one project with its manager, folder, client and the accepted version", async () => {
  const input = { title: "Atlas Customer Support Platform", clientName: "Atlas Manufacturing", managerId: "pm", memberIds: ["dev"], newFolderName: "Atlas Manufacturing", contactName: "Adam Atlas", contactEmail: "adam@atlas.example", startDate: "2026-12-01", dueDate: "2027-06-30" };
  const all = await Promise.all([w.convert(demoId, w.who.sally, input), w.convert(demoId, w.who.sally, input)]); all.push(await w.convert(demoId, w.who.sally, input));
  assert.deepEqual(all.map((r) => r.status).sort(), [200, 200, 201]); assert.equal(new Set(all.map((r) => r.body.projectId)).size, 1);
  pid = String(all[0].body.projectId);
  assert.equal(await w.count(`SELECT count(*) FROM project`), 1);
  const p = (await w.rows(`SELECT p.*, f.name AS folder FROM project p JOIN project_folder f ON f.id=p.folder_id WHERE p.id=$1`, [pid]))[0], c = (await w.rows(`SELECT * FROM project_conversion WHERE demo_id=$1`, [demoId]))[0];
  assert.deepEqual([p.manager_id, p.folder, p.client_name], ["pm", "Atlas Manufacturing", "Atlas Manufacturing"]);
  assert.ok(c.accepted_commit && c.accepted_deployment_id && c.accepted_deployment_url);
});

test("stage 4, contract: 300,000 EGP in three parts, 100,000 collected, and the monthly service kept apart", async () => {
  await ok(200, w.who.pm, "members", "POST", { userId: "fin" }).catch(() => ok(200, w.who.boss, "members", "POST", { userId: "fin" }));
  await ok(200, w.who.fin, "finance", "PATCH", { valueMinor: "30000000", currency: "EGP", plan: "INSTALMENTS", instalments: 3, startDate: "2026-12-01", monthlyMinor: "1500000", subscriptionStart: "2026-12-01" });
  const f = await ok(200, w.who.fin, "finance", "PATCH", { collectedMinor: "10000000" }), text = JSON.stringify(f);
  const t = f.totals as Row;
  assert.deepEqual([String(f.contract.value_minor), String(f.contract.collected_minor), String(f.contract.monthly_minor)], ["30000000", "10000000", "1500000"], text);
  assert.ok(Object.values(t).map(String).includes("20000000"), `200,000 left: ${JSON.stringify(t)}`);
  assert.deepEqual(f.schedule.map((s: Row) => [String(s.amount_minor), String(s.paid_minor)]), [["10000000", "10000000"], ["10000000", "0"], ["10000000", "0"]]);
  const { financeReport } = await import("@/lib/finance-report"), report = await financeReport({ userId: "boss", admin: true });
  assert.ok(JSON.stringify(report).includes("20000000"), "the finance page has the same remainder");
});

test("stage 5, team: the manager edits, members only look, money and strangers stay out", async () => {
  const { pm, dev, fin, sam } = w.who;
  await ok(200, pm, "project", "PATCH", { description: "Support platform with an AI assistant" });
  await ok(200, dev, "project", "GET"); await ok(403, dev, "project", "PATCH", { title: "Mine" }); await ok(403, dev, "tasks", "POST", { title: "Mine" });
  for (const u of [pm, dev]) await ok(403, u, "finance", "GET");
  await ok(200, fin, "finance", "GET");
  for (const u of [outsider, sam]) assert.ok([403, 404].includes((await call(u, "project", "GET")).status), u.id);
  await ok(401, null, "project", "GET");
  assert.ok(!JSON.stringify(await ok(200, pm, "project", "GET")).includes("30000000"));
});

test("stage 6, plan: three milestones, twelve tasks, weight 100, and importing again changes nothing", async () => {
  const contact = (await w.rows<{ id: string }>(`SELECT id FROM project_contact WHERE project_id=$1 AND lower(value)='adam@atlas.example'`, [pid]))[0];
  const granted = await (await import("@/lib/client-portal")).grantPortalAccess(pid, String(contact.id), "boss"); assert.ok(granted);
  client = String((await w.rows<{ client_id: string }>(`SELECT client_id FROM project_client WHERE project_id=$1`, [pid]))[0].client_id);
  const made = await sendPlan(plan()); assert.equal(made.status, 201, JSON.stringify(made.body));
  const seen = await openPlan(made.body.id); assert.deepEqual([seen.state.diff.summary.milestonesCreated, seen.state.diff.summary.tasksCreated], [3, 12]);
  assert.equal((await tasks()).length, 0, "nothing before approval");
  const done = await approvePlan(made.body.id); assert.deepEqual([done.status, done.body.result.milestones, done.body.result.tasks, done.body.result.dependencies], [200, 3, 12, 9]);
  assert.equal((await approvePlan(made.body.id)).status, 200); assert.equal((await sendPlan(plan())).status, 409);
  assert.deepEqual([(await tasks()).length, (await tasks()).reduce((s, t) => s + Number(t.weight), 0), await w.count(`SELECT count(*) FROM project_milestone WHERE project_id=$1`, [pid])], [12, 100, 3]);
  assert.equal(await progress(), 0);
});

test("stage 7, work: finished weight 40 of 100 is 40% on every screen", async () => {
  await ok(200, w.who.pm, "project", "PATCH", { status: "ACTIVE" });
  await set("Set up", { assigneeId: "dev", priority: "HIGH" }); await set("Set up", { status: "IN_PROGRESS" }, w.who.dev);
  for (const t of TITLES.slice(0, 4)) await set(t, { status: "DONE" });
  assert.equal(await progress(), 40);
});

let bug = "";
const say = async (body: string) => {
  await ok(201, null, "comments", "POST", { body });
  const before = new Set((await w.rows(`SELECT id FROM ai_project_suggestion WHERE project_id=$1`, [pid])).map((s) => s.id)), had = (await tasks()).length;
  await (await import("@/lib/intelligence/analysis")).analyzeDiscussion(pid);
  return { made: (await tasks()).slice(had), suggested: (await w.rows(`SELECT * FROM ai_project_suggestion WHERE project_id=$1 ORDER BY id`, [pid])).filter((s) => !before.has(s.id)) };
};
test("stage 8, messages: work, repeats, extra scope, approval, a payment claim and thanks each get their own treatment", async () => {
  const { pool } = w.db;
  const login = await import("@/lib/client-portal"), { hashPassword } = await import("@/lib/passwords");
  await pool.query(`UPDATE client_account SET password_hash=$2 WHERE id=$1`, [client, await hashPassword("atlas-password-1")]);
  const s = await login.clientLogin("adam@atlas.example", "atlas-password-1") as unknown as Row; assert.ok(s.token, JSON.stringify(s)); cookie = String(s.token);
  const switched = await call(w.who.pm, "automation", "PUT", { mode: "AUTO_CREATE_SAFE_TASKS", portalMessages: true, teamDiscussion: true }); assert.equal(switched.status, 200, JSON.stringify(switched.body));

  const one = await say("The login button is broken on mobile.");
  assert.equal(one.made.length, 1, JSON.stringify(one.suggested)); assert.match(one.made[0].title, /^Investigate/); bug = String(one.made[0].id);
  const weight = Number(one.made[0].weight); assert.equal(await progress(), Math.round(4000 / (100 + weight)), "the new task counts");

  const two = await say("As mentioned previously, the mobile login is broken.");
  assert.equal(two.made.length, 0, "no second task"); assert.ok((await w.rows(`SELECT 1 FROM project_task_source WHERE task_id=$1`, [bug])).length >= 2 || two.suggested.some((x) => String(x.target_id) === bug), JSON.stringify(two.suggested));

  const at = await progress(), three = await say("Please also develop a native mobile application.");
  assert.deepEqual([three.made.length, three.suggested.map((x) => [x.type, x.status])], [0, [["FLAG_SCOPE_CHANGE", "PENDING"]]]); assert.equal(await progress(), at, "a scope question changes no progress");

  const four = await say("We approve the proposed dashboard design.");
  assert.equal(four.made.length, 0); assert.ok(four.suggested.some((x) => ["RECORD_APPROVAL", "RECORD_CLIENT_DECISION"].includes(String(x.type))), JSON.stringify(four.suggested));

  const five = await say("The second payment has been transferred.");
  assert.equal(five.made.length, 0); assert.ok(five.suggested.some((x) => x.type === "FLAG_FINANCIAL_EVENT"), JSON.stringify(five.suggested));
  assert.equal(String((await w.rows(`SELECT collected_minor FROM project_contract WHERE project_id=$1`, [pid]))[0].collected_minor), "10000000", "never booked by itself");
  const told = (await w.rows(`SELECT DISTINCT user_id FROM project_notification WHERE project_id=$1 AND (kind ILIKE '%FINANC%' OR kind ILIKE '%PAYMENT%' OR title ILIKE '%payment%' OR title ILIKE '%financ%')`, [pid])).map((r) => r.user_id);
  assert.ok(told.includes("fin"), `finance is told: ${JSON.stringify(await w.rows(`SELECT user_id,kind,title FROM project_notification WHERE project_id=$1`, [pid]))}`); assert.ok(!told.includes("dev") && !told.includes("pm"), "and nobody without finance access");

  const six = await say("Thank you."); assert.deepEqual([six.made.length, six.suggested.length], [0, 0]);
});

test("stage 9, revised plan: finished and hand-edited work stays, nothing disappears, applied once", async () => {
  await set("Connect the assistant", { title: "Connect the assistant to the Atlas help centre" });
  const before = await tasks(), v2 = plan(2, (p) => {
    p.tasks[0].title = "Rebuild the staging environment"; p.tasks[4].title = "Connect the assistant to the wiki"; p.tasks[5].weight = 15;
    p.tasks = p.tasks.filter((t) => t.key !== "T11"); p.tasks.find((t) => t.key === "T12")!.dependsOn = ["T10"];
    for (const [key, title] of [["T13", "Write the privacy notice"], ["T14", "Prepare the Arabic answers"]]) p.tasks.push({ ...p.tasks[0], key, title, weight: 5, dependsOn: [], milestoneKey: "M2" });
    p.deliverables[0].taskKeys = p.tasks.map((t) => t.key);
  });
  const made = await sendPlan(v2); assert.equal(made.status, 201, JSON.stringify(made.body));
  const { state } = await openPlan(made.body.id), item = (k: string) => state.diff.items.find((i: Row) => i.ref === `TASK:${k}`);
  assert.deepEqual([item("T1").changes[0].state, item("T5").changes[0].state, item("T6").changes[0].state, item("T11").status, item("T13").status, item("T14").status], ["completed", "conflict", "update", "omitted", "new", "new"]);
  assert.ok(state.diff.progress.after < state.diff.progress.now);
  const all = await Promise.all([approvePlan(made.body.id), approvePlan(made.body.id)]); assert.ok(all.every((r) => r.status === 200), JSON.stringify(all));
  const now = await tasks(); assert.equal(now.length, before.length + 2);
  assert.deepEqual([(await task("Set up the staging")).status, (await task("Connect the assistant")).title, Number((await task("Write the assistant")).weight), (await task("Train the support team")).status], ["DONE", "Connect the assistant to the Atlas help centre", 15, "TODO"]);
  assert.equal(await progress(), state.diff.progress.after, "as announced");
});

test("stage 10, delivery: 100%, delivered, and the money still owed and the service go on", async () => {
  for (const t of await tasks()) if (t.status !== "DONE") await ok(200, w.who.pm, "task", "PATCH", { status: "DONE" }, { taskId: String(t.id) });
  assert.equal(await progress(), 100);
  await ok(200, w.who.boss, "project", "PATCH", { serviceStatus: "ACTIVE" });
  await ok(200, w.who.boss, "project", "PATCH", { status: "COMPLETED" });
  const f = await ok(200, w.who.fin, "finance", "GET"); assert.ok(Object.values(f.totals).map(String).includes("20000000")); assert.equal(String(f.contract.monthly_minor), "1500000");
  const p = (await w.rows(`SELECT status,service_status FROM project WHERE id=$1`, [pid]))[0]; assert.deepEqual([p.status, p.service_status], ["COMPLETED", "ACTIVE"]);
  assert.ok((await w.rows(`SELECT 1 FROM project_activity WHERE project_id=$1`, [pid])).length > 10);
});

const batch = async (key: string, events: unknown[]) => { const r = await (await import("@/app/api/telemetry/v1/batch/route")).POST(new Request(`${ORIGIN}/api/telemetry/v1/batch`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ events }) })); return { status: r.status, body: await r.json() }; };
let liveKey = "";
test("stage 11, production AI: tokens, cost, tasks, intents and budget match the hand calculation; staging and our own AI cost stay apart", async () => {
  const { boss } = w.who, prices = await import("@/lib/telemetry/price-admin"), A = await import("@/lib/telemetry/aggregate");
  for (const [model, input, output, cacheRead] of [["big", "4", "20", "0.4"], ["small", "1", "5", "0.1"]]) await prices.addPrice({ provider: "acme", model, effectiveFrom: "2026-01-01", input, output, cacheRead, source: "fixture", verifiedOn: "2026-01-01" }, "boss");
  await ok(200, boss, "ai", "PUT", { usesAi: true, complexity: "HIGH", timezone: "UTC", monthlyBudgetMinor: "20000", budgetCurrency: "USD", intents: ["order_status", "returns"], features: ["chat"] });
  const add = async (environment: string) => { const d = await ok(201, boss, "deployments", "POST", { name: `Assistant ${environment}`, environment, applicationId: `atlas-${environment.toLowerCase()}` }); const id = String(d.id ?? d.deployments?.find((x: Row) => x.environment === environment)?.id); return { id, key: String((await ok(201, boss, "keys", "POST", {}, { deployment: id })).key) }; };
  const live = await add("PRODUCTION"), staging = await add("STAGING"); appId = live.id; liveKey = live.key;
  const at = new Date().toISOString(), base = () => ({ schemaVersion: 1, eventId: randomUUID(), occurredAt: at });
  const model = (name: string, flow: string, tokens: Row, over: Row = {}) => ({ ...base(), type: "model.call", provider: "acme", model: name, tokens, outcome: "success", durationMs: 800, workflowId: flow, feature: "chat", ...over });
  const step = (type: string, flow: string, over: Row = {}) => ({ ...base(), type, workflowId: flow, ...over });
  const events = [
    step("workflow.started", "flow-0001", { intent: "order_status" }), model("big", "flow-0001", { input: 1_000_000, output: 200_000, cacheRead: 500_000 }), step("workflow.completed", "flow-0001"),
    step("workflow.started", "flow-0002", { intent: "order_status" }), model("small", "flow-0002", { input: 2_000_000, output: 400_000 }), step("workflow.completed", "flow-0002"),
    step("workflow.started", "flow-0003", { intent: "returns" }), model("small", "flow-0003", { input: 1_000_000, output: 200_000 }), step("human.escalation", "flow-0003"), step("workflow.completed", "flow-0003"),
    step("workflow.started", "flow-0004", { intent: "returns" }), model("big", "flow-0004", { input: 0, output: 0 }, { outcome: "error", errorCategory: "timeout" }), step("workflow.failed", "flow-0004", { errorCategory: "timeout" }),
  ];
  const first = await batch(live.key, events); assert.ok([200, 202, 207].includes(first.status), JSON.stringify(first));
  const again = await batch(live.key, events); assert.ok(JSON.stringify(again.body).includes("duplicate"));
  await batch(staging.key, [model("big", "flow-test", { input: 9_000_000, output: 9_000_000 })]);
  for (const d of [live, staging]) await A.aggregateDeployment(d.id);
  const a = await ok(200, boss, "analytics", "GET", undefined, {}, "?range=month");
  // big: 4 + 4 + 0.2 = 8.20; small: 2 + 2 = 4, then 1 + 1 = 2. Together 14.20 USD, over three completed tasks
  assert.equal(String(a.usage.cost[0].pico), "14200000000000"); assert.equal(a.usage.cost[0].currency, "USD"); assert.equal(a.usage.calls, 4);
  assert.deepEqual([a.usage.input, a.usage.output, a.usage.cacheRead], [4_000_000, 800_000, 500_000]);
  assert.deepEqual([a.activity.workflows, a.activity.completed, a.activity.failed, a.activity.handedOff, a.rates.success], [4, 3, 1, 1, 75]);
  const { perUnit } = await import("@/lib/telemetry/metrics"); assert.equal(perUnit(a.usage.cost[0].pico, a.activity.completed), "4733333333333"); // 4.73 USD per completed task
  assert.deepEqual(a.intents.map((i: Row) => [i.code, i.count]).sort(), [["order_status", 2], ["returns", 2]]); assert.equal(a.models.length, 2);
  const month = JSON.stringify(a.month); assert.ok(month.includes("14200000000000") && month.includes("7.1"), `7.1% of 200 USD: ${month}`);
  const test = await ok(200, boss, "analytics", "GET", undefined, {}, "?range=month&environment=STAGING"); assert.equal(test.usage.calls, 1);
  assert.equal(await w.count(`SELECT count(*) FROM ai_usage_record WHERE provider='acme'`), 0, "our own AI cost is another ledger");
  assert.ok(!JSON.stringify(await ok(200, w.who.pm, "analytics", "GET", undefined, {}, "?range=month")).includes("14200000000000"), "no cost without finance access");
});

test("stage 12, archive: history and money stay, changes are refused, the portal closes, and monitoring rests until it is restored", async () => {
  const count = () => w.rows(`SELECT (SELECT count(*) FROM project_collection_event WHERE project_id=$1)::int AS money,(SELECT count(*) FROM project_task WHERE project_id=$1)::int AS tasks,(SELECT count(*) FROM ai_usage_event WHERE deployment_id=$2)::int AS events,(SELECT collected_minor::text FROM project_contract WHERE project_id=$1) AS collected`, [pid, appId]);
  const before = await count();
  await ok(200, w.who.boss, "project", "DELETE");
  assert.deepEqual(await count(), before); assert.ok(await w.count(`SELECT count(*) FROM project_activity WHERE project_id=$1`, [pid]));
  for (const [route, method, body] of [["project", "PATCH", { title: "X" }], ["tasks", "POST", { title: "X" }], ["members", "POST", { userId: "outsider" }], ["finance", "PATCH", { collectedMinor: "1" }], ["plans", "POST", { text: "{}" }], ["ai", "PUT", { usesAi: "no" }]] as const) for (const u of [w.who.pm, w.who.boss, w.who.fin]) assert.ok((await call(u, route, method, body)).status >= 400, `${u.id} ${route}`);
  assert.deepEqual(await count(), before);
  assert.equal((await call(null, "comments", "POST", { body: "Hello?" })).status, 404, "the client's door is closed");
  const r = await batch(liveKey, [{ schemaVersion: 1, eventId: randomUUID(), type: "model.call", occurredAt: new Date().toISOString(), provider: "acme", model: "small", tokens: { input: 10, output: 1 }, outcome: "success" }]);
  // the documented rule: nobody could take back a leaked key of a closed project, so its keys rest until it is restored
  assert.equal(r.status, 403);
  await ok(200, w.who.boss, "restore", "POST"); assert.ok((await batch(liveKey, [{ schemaVersion: 1, eventId: randomUUID(), type: "feature.used", feature: "chat", occurredAt: new Date().toISOString() }])).status < 300);
  assert.equal(await progress(), 100); await ok(200, w.who.fin, "finance", "GET");
});
