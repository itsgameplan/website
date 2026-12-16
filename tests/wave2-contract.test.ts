import { strict as assert } from "node:assert";
import { after, before, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { addProject, addTaskRow, addUser } from "./helpers/seed";
import { addDemo, addDocument, ctx, installWave2, is, n, request, signInAs, type Db } from "./helpers/wave2";
import type { AppUser } from "@/lib/permissions";

/** Wave 2: the signed contract, who may see it, and money that outlives the delivery. */
let db: Db;
const who = {} as Record<"boss" | "fin" | "pm" | "pmfin" | "dev" | "sally", AppUser>;
let finance: typeof import("@/lib/finance");
let collab: typeof import("@/lib/collaboration");
let financeRoute: typeof import("@/app/api/admin/projects/[id]/finance/route");
let documentsRoute: typeof import("@/app/api/admin/projects/[id]/documents/route");
let documentRoute: typeof import("@/app/api/admin/projects/[id]/documents/[documentId]/route");
const NOW = new Date("2026-06-10T09:00:00Z");

before(async () => {
  db = await installWave2();
  for (const [id, role] of [["boss", "ADMIN"], ["fin", "FINANCE"], ["pm", "PROJECT_MANAGER"], ["pmfin", "PROJECT_MANAGER"], ["dev", "MEMBER"], ["sally", "SALES"]] as const) who[id] = await addUser(db.pool, id, role);
  finance = await import("@/lib/finance");
  collab = await import("@/lib/collaboration");
  financeRoute = await import("@/app/api/admin/projects/[id]/finance/route");
  documentsRoute = await import("@/app/api/admin/projects/[id]/documents/route");
  documentRoute = await import("@/app/api/admin/projects/[id]/documents/[documentId]/route");
});
beforeEach(() => signInAs(null));
after(async () => { await db.db.close(); });

let seq = 0;
const team = () => addProject(db.pool, `contract-${++seq}`, `Contract ${seq}`, "Acme", [{ id: "pm", canEdit: true }, { id: "pmfin", canEdit: true, finance: true }, { id: "dev" }, { id: "sally" }, { id: "fin" }]);
const next = (method: string, body?: unknown) => new NextRequest(request(method, body));
const contractRow = async (id: string) => (await db.pool.query(`SELECT * FROM project_contract WHERE project_id=$1`, [id])).rows[0];

test("09 finance attaches the signed contract: the stored row itself, with its signing date", async () => {
  const id = await team(), doc = await addDocument(db, id, "signed.pdf", "pm");
  const stored = async () => (await db.pool.query(`SELECT * FROM project_document WHERE id=$1`, [doc])).rows[0];
  const before = await stored(), rows = await n(db, `SELECT count(*) FROM project_document`);
  signInAs(who.fin);
  const patch = (body: object) => financeRoute.PATCH(next("PATCH", body), ctx({ id }));
  assert.equal((await (await patch({ valueMinor: "500000", currency: "EGP" })).json()).contract_state, "UNSIGNED");
  assert.equal((await (await patch({ signatureDate: "2026-05-04" })).json()).contract_state, "NO_DOCUMENT");
  const res = await patch({ documentId: doc });
  assert.equal(res.status, 200);
  const saved = await res.json();
  assert.equal(saved.contract_state, "SIGNED");
  assert.deepEqual([saved.contract.document, saved.contract.signature_date, saved.contract.value_minor], [{ id: doc, name: "signed.pdf" }, "2026-05-04", "500000"]);
  assert.equal(String((await contractRow(id)).document_id), doc);
  assert.equal(await n(db, `SELECT count(*) FROM project_document`), rows, "no copy");
  assert.deepEqual(await stored(), { ...before, finance_only: true });
  // saving figures again keeps the document and the date
  await patch({ valueMinor: "600000" });
  assert.deepEqual([String((await contractRow(id)).document_id), (await finance.getProjectFinance(Number(id))).contract!.signature_date], [doc, "2026-05-04"]);
});

test("09b a document of another project, a deleted one or a made-up one is refused, and nothing is saved", async () => {
  const id = await team(), other = await team(), foreign = await addDocument(db, other, "theirs.pdf"), gone = await addDocument(db, id, "gone.pdf");
  await db.pool.query(`UPDATE project_document SET deleted_at=now() WHERE id=$1`, [gone]);
  await finance.saveFinance(Number(id), "fin", { valueMinor: "1000", currency: "EGP" });
  signInAs(who.fin);
  for (const documentId of [foreign, gone, "999999", "x", "0"]) assert.equal((await financeRoute.PATCH(next("PATCH", { documentId, valueMinor: "9999" }), ctx({ id }))).status, 404, documentId);
  assert.equal((await financeRoute.PATCH(next("PATCH", { signatureDate: "2026-02-30" }), ctx({ id }))).status, 400);
  const c = await contractRow(id);
  assert.deepEqual([String(c.value_minor), c.document_id, c.signature_date], ["1000", null, null]);
  assert.equal(await n(db, `SELECT count(*) FROM project_document WHERE id=$1 AND finance_only`, [foreign]), 0, "the other project's document is not hidden by the attempt");
});

test("09c only finance, owners and admins may change the contract", async () => {
  const id = await team(), doc = await addDocument(db, id, "c.pdf");
  for (const user of ["pm", "pmfin", "dev", "sally"] as const) {
    signInAs(who[user]);
    assert.equal((await financeRoute.PATCH(next("PATCH", { documentId: doc }), ctx({ id }))).status, 403, user);
    assert.equal((await financeRoute.GET(next("GET"), ctx({ id }))).status, user === "pmfin" ? 200 : 403, user);
  }
});

test("10 a finance-only document and the contract figures are hidden from people without finance access", async () => {
  const id = await team(), doc = await addDocument(db, id, "secret-contract.pdf", "pm"), plain = await addDocument(db, id, "brief.pdf", "pm");
  const comment = await collab.addComment(id, "pm", "See attached", [], undefined, [doc, plain]);
  await collab.assignDocument(id, doc, "pm", ["dev"], null);
  await finance.saveFinance(Number(id), "fin", { valueMinor: "7654321", monthlyMinor: "123456", subscriptionStart: "2026-01-01", currency: "EGP", documentId: doc, signatureDate: "2026-05-04" });

  for (const [user, sees] of [["boss", true], ["fin", true], ["pmfin", true], ["pm", false], ["dev", false], ["sally", false]] as const) {
    signInAs(who[user]);
    const list = (await (await documentsRoute.GET(next("GET"), ctx({ id }))).json()).documents as { id: string; can_delete: boolean }[];
    assert.deepEqual(list.map((d) => String(d.id)).sort(), (sees ? [doc, plain] : [plain]).sort(), `${user} list`);
    if (sees) assert.equal(list.find((d) => String(d.id) === doc)!.can_delete, user !== "pmfin", `${user} delete`);
    // storage is not available in tests: with access the call gets as far as storage, without it the answer is 404
    const link = await collab.documentUrl(id, doc, await collab.projectFinanceLevel(who[user], id)).then(() => null, (e: unknown) => e);
    assert.equal((link as { status?: number } | null)?.status, sees ? undefined : 404, `${user} link`);
    if (!sees) assert.equal((await documentRoute.GET(next("GET"), ctx({ id, documentId: doc }))).status, 404, `${user} link route`);
    const { comments } = await collab.listComments(id, { userId: user, canModerate: false });
    const shown = comments.find((c) => c.id === comment)!;
    assert.ok(!JSON.stringify(shown).includes("secret-contract"), `${user} comment`);
    assert.ok(JSON.stringify(shown).includes("brief.pdf"));
  }
  const assignments = await import("@/app/api/admin/projects/[id]/documents/[documentId]/assignments/route");
  signInAs(who.dev);
  assert.equal((await assignments.PATCH(next("PATCH", {}), ctx({ id, documentId: doc }))).status, 404, "someone assigned before it became a contract");
  await assert.rejects(collab.assignDocument(id, doc, "pm", ["dev"], null), is(404));
  await assert.rejects(collab.addComment(id, "pm", "Again", [], undefined, [doc]), is(400));
  assert.equal((await collab.listDocuments(id, { userId: "pm", canModerate: true })).length, 1, "no finance level given means none, even for the uploader");

  const { getProject, dashboardData, listProjects } = await import("@/lib/workspace-read");
  const page = JSON.stringify([await getProject(id), await dashboardData({ userId: "pm", admin: false }), await listProjects({ userId: "pm", admin: false }, new URLSearchParams())]);
  for (const secret of ["7654321", "123456", "secret-contract", "signature_date", "value_minor"]) assert.ok(!page.includes(secret), `project screens contain ${secret}`);
});

test("10b uploading a contract as finance-only needs finance edit rights", async () => {
  const id = await team();
  const form = () => { const f = new FormData(); f.set("file", new File(["%PDF-1.4 x"], "c.pdf", { type: "application/pdf" })); f.set("financeOnly", "1"); return f; };
  for (const user of ["pm", "pmfin"] as const) {
    signInAs(who[user]);
    const req = new NextRequest("http://localhost:3000/x", { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-length": "400" }, body: form() });
    assert.equal((await documentsRoute.POST(req, ctx({ id }))).status, 403, user);
  }
  assert.equal(await n(db, `SELECT count(*) FROM project_document WHERE project_id=$1`, [id]), 0);
});

test("the contract document in use cannot be deleted until it is detached", async () => {
  const id = await team(), doc = await addDocument(db, id, "in-use.pdf", "pm");
  await finance.saveFinance(Number(id), "fin", { valueMinor: "1000", currency: "EGP", documentId: doc });
  for (const [user, code] of [["boss", 409], ["fin", 409], ["pm", 404]] as const) await assert.rejects(collab.projectFinanceLevel(who[user], id).then((level) => collab.deleteDocument(id, doc, user, true, level)), is(code), user);
  await finance.saveFinance(Number(id), "fin", { documentId: null });
  assert.equal((await contractRow(id)).document_id, null);
  await assert.rejects(collab.deleteDocument(id, doc, "pm", true, "none"), is(404), "once a contract, always finance-only");
  await assert.rejects(collab.deleteDocument(id, doc, "pmfin", true, "view"), is(403));
  assert.equal(await collab.deleteDocument(id, doc, "fin", false, "edit"), `k/${id}/in-use.pdf`);
  const log = (await db.pool.query(`SELECT action FROM project_activity WHERE project_id=$1 AND action LIKE 'contract.%' ORDER BY id`, [id])).rows.map((r) => r.action);
  assert.deepEqual(log, ["contract.document_attached", "contract.document_detached"]);
});

test("12 completing a project keeps its outstanding payments and leaves contract and collection rows alone", async () => {
  const { updateProject } = await import("@/lib/projects");
  const id = await team(), pid = Number(id);
  await finance.saveFinance(pid, "fin", { valueMinor: "100000", currency: "EGP", collectedMinor: "40000", startDate: "2026-01-01" }, NOW);
  const rows = async () => [await contractRow(id), (await db.pool.query(`SELECT * FROM project_collection_event WHERE project_id=$1`, [id])).rows, (await db.pool.query(`SELECT * FROM project_financial_summary WHERE project_id=$1`, [id])).rows];
  const before = await rows(), totals = (await finance.getProjectFinance(pid, NOW)).totals;
  await updateProject(id, { status: "COMPLETED" }, "pm");
  assert.deepEqual(await rows(), before);
  const after = (await finance.getProjectFinance(pid, NOW)).totals;
  assert.deepEqual(after, totals);
  assert.equal(after.remaining, "60000");
});

test("13 a completed project keeps its monthly income and its service status", async () => {
  const { updateProject } = await import("@/lib/projects");
  const id = await team(), pid = Number(id);
  await finance.saveFinance(pid, "fin", { monthlyMinor: "25000", subscriptionStart: "2026-01-01", currency: "EGP" }, NOW);
  await updateProject(id, { serviceStatus: "ACTIVE" }, "pm");
  await updateProject(id, { status: "COMPLETED" }, "pm");
  assert.equal((await db.pool.query(`SELECT service_status FROM project WHERE id=$1`, [id])).rows[0].service_status, "ACTIVE");
  assert.equal((await finance.getProjectFinance(pid, NOW)).totals.mrr, "25000");
  // and ending the service says nothing about money
  await updateProject(id, { serviceStatus: "ENDED" }, "pm");
  const row = (await db.pool.query(`SELECT status,service_status FROM project WHERE id=$1`, [id])).rows[0];
  assert.deepEqual([row.status, row.service_status, (await finance.getProjectFinance(pid, NOW)).totals.mrr], ["COMPLETED", "ENDED", "25000"]);
});

test("14 archive then restore keeps tasks, documents, activity, contract and conversion", async () => {
  const { archiveProject, restoreProject } = await import("@/lib/projects");
  const { convertDemo } = await import("@/lib/demo-conversion");
  const id = String((await convertDemo(await addDemo(db, "Archive me", "sally"), { title: "Archive me", clientName: "Acme", managerId: "pm" }, who.sally)).projectId);
  await addTaskRow(db.pool, id, "Kept", { status: "DONE" });
  const doc = await addDocument(db, id, "kept.pdf", "pm");
  await finance.saveFinance(Number(id), "boss", { valueMinor: "1000", currency: "EGP", documentId: doc, signatureDate: "2026-05-04" });
  const read = async () => Promise.all(["project_task", "project_document", "project_contract", "project_conversion", "project_member", "project_demo_link"].map(async (t) => (await db.pool.query(`SELECT * FROM ${t} WHERE project_id=$1 ORDER BY 1,2`, [id])).rows));
  const activity = async () => (await db.pool.query(`SELECT * FROM project_activity WHERE project_id=$1 ORDER BY id`, [id])).rows;
  const before = await read(), log = await activity();
  await archiveProject(id, "boss");
  signInAs(who.boss);
  assert.equal((await financeRoute.GET(next("GET"), ctx({ id }))).status, 404, "closed while archived");
  await restoreProject(id, "boss");
  assert.deepEqual(await read(), before);
  const now = await activity();
  assert.deepEqual(now.slice(0, log.length), log);
  assert.deepEqual(now.slice(log.length).map((a) => a.action), ["project.archived", "project.restored"]);
  const { getProject } = await import("@/lib/workspace-read");
  const p = await getProject(id);
  assert.deepEqual([p.manager?.id, p.accepted_demo?.title], ["pm", "Archive me"]);
});
