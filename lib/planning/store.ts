import "server-only";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { enqueue } from "@/lib/intelligence/jobs";
import { planningAvailable } from "@/lib/planning/ai";
import { checkPlan, type Issue } from "@/lib/planning/check";
import { comparePlan, type Diff, type Live, type Review } from "@/lib/planning/diff";
import { digestOf, readText, readUpload } from "@/lib/planning/documents";
import { PlanError } from "@/lib/planning/errors";
import { keySchema, parsePlan, type Plan } from "@/lib/planning/format";
import { planJobKey } from "@/lib/planning/process";

/**
 * Plan imports: creating, reading, editing, cancelling and retrying. Callers have already checked that the person may edit
 * this project; every statement here is bound to that project id, whatever the uploaded document says.
 */
type Db = Pick<PoolClient, "query">;
const ID = /^[1-9]\d{0,17}$/;
export const importKey = (v: string) => { if (!ID.test(v)) throw new PlanError("Plan not found.", 404); return v; };
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

/** Refuses an archived, completed or cancelled project. */
export async function assertOpen(db: Db, projectId: string) {
  const { rows } = await db.query(`SELECT status FROM project WHERE id=$1 AND archived=false`, [projectId]);
  if (!rows[0]) throw new PlanError("Project not found.", 404);
  if (["COMPLETED", "CANCELLED"].includes(rows[0].status)) throw new PlanError(`This project is ${String(rows[0].status).toLowerCase()}. Reopen it before importing a plan.`, 409);
}

/* ───────────── creating ───────────── */

/** An import that is the same plan again: one still open, or the latest approved revision. Older revisions may come back on purpose. */
async function existing(projectId: string, planKey: string | null, digest: string) {
  const { rows } = await pool.query<{ id: string; status: string }>(
    `SELECT id, status FROM project_plan_import i WHERE project_id=$1 AND source_digest=$2 AND ($3::text IS NULL OR plan_key=$3)
       AND (status IN ('PROCESSING','READY','FAILED') OR (status='APPLIED' AND revision=(SELECT max(revision) FROM project_plan_import WHERE project_id=$1 AND plan_key=i.plan_key AND status='APPLIED')))
     ORDER BY (status='APPLIED') DESC, id DESC LIMIT 1`, [projectId, digest, planKey]);
  return rows[0] ?? null;
}
function reopened(found: { id: string; status: string } | null) {
  if (!found) throw new PlanError("This plan was changed at the same moment. Try again.", 409);
  if (found.status === "APPLIED") throw new PlanError("This exact plan has already been imported into this project. Change it and import it again to make a revision.", 409, { importId: String(found.id) });
  return { id: String(found.id), created: false, queued: false };
}

/** `revises`: the plan key this document is a new version of (documents and briefs only; a structured plan names its own). */
export type NewImport = { file?: File | null; text?: string | null; revises?: string | null };
export async function createImport(projectId: string, input: NewImport, userId: string) {
  await assertOpen(pool, projectId);
  if (!input.file && !input.text?.trim()) throw new PlanError("Choose a file or paste the plan.");
  const read = input.file ? await readUpload(input.file) : readText(input.text!);
  const name = input.file ? input.file.name.replace(/[\\/\x00-\x1f]/g, "_").slice(0, 180) : "Pasted text";
  const insert = async (v: { key: string; kind: string; digest: string; status: string; text: string | null; plan: Plan | null }) => {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO project_plan_import(project_id,plan_key,status,stage,source_kind,source_name,source_digest,source_text,original,proposal,created_by)
       VALUES($1,$2,$3::text,CASE WHEN $3::text='PROCESSING' THEN 'queued' END,$4,$5,$6,$7,$8::jsonb,$8::jsonb,$9) ON CONFLICT (project_id,plan_key,source_digest) WHERE status IN ('PROCESSING','READY','FAILED') DO NOTHING RETURNING id`,
      [projectId, v.key, v.status, v.kind, name, v.digest, v.text, v.plan && JSON.stringify(v.plan), userId]);
    return rows[0] ? String(rows[0].id) : null; // null: the same upload arrived twice at once
  };

  if ("plan" in read) {
    const parsed = parsePlan(read.plan);
    if (parsed.errors) throw new PlanError("This plan can't be imported yet.", 422, { details: parsed.errors });
    const digest = digestOf(JSON.stringify(parsed.plan)), key = parsed.plan.planKey;
    const found = await existing(projectId, key, digest);
    if (found) return reopened(found);
    const id = await insert({ key, kind: "JSON", digest, status: "READY", text: null, plan: parsed.plan });
    return id ? { id, created: true, queued: false } : reopened(await existing(projectId, key, digest));
  }

  if (!planningAvailable()) throw new PlanError("Planning from a document needs the AI, which is not switched on here. Import a structured JSON plan instead: download the template, or use the prompt with another AI.", 503);
  const digest = digestOf(read.source.text), same = await existing(projectId, null, digest);
  if (same) return reopened(same);
  const keys = (await pool.query<{ plan_key: string }>(`SELECT DISTINCT plan_key FROM project_plan_import WHERE project_id=$1`, [projectId])).rows.map((r) => r.plan_key);
  let key = input.revises || "";
  if (key && !(keySchema.safeParse(key).success && keys.includes(key))) throw new PlanError("The plan this should replace was not found.", 404);
  for (let n = 1; !key; n++) if (!keys.includes(`plan-${n}`)) key = `plan-${n}`;
  const id = await insert({ key, kind: input.file ? "DOCUMENT" : "TEXT", digest, status: "PROCESSING", text: read.source.text, plan: null });
  if (!id) return reopened(await existing(projectId, key, digest));
  await enqueue("PROJECT_PLAN", { payload: { importId: id }, idempotencyKey: planJobKey(id), maxAttempts: 3 });
  return { id, created: true, queued: true };
}

/* ───────────── reading ───────────── */

export async function loadLive(db: Db, projectId: string, planKey: string): Promise<Live> {
  const tasks = await db.query(`SELECT id,title,description,priority,weight,status,due_at,milestone_id FROM project_task WHERE project_id=$1 ORDER BY id`, [projectId]);
  const milestones = await db.query(`SELECT id,title,description,to_char(due_date,'YYYY-MM-DD') AS due FROM project_milestone WHERE project_id=$1 ORDER BY position,id`, [projectId]);
  const items = await db.query(`SELECT kind,item_key,milestone_id,task_id,base FROM project_plan_item WHERE project_id=$1 AND plan_key=$2 ORDER BY kind,item_key`, [projectId, planKey]);
  const deps = await db.query(`SELECT task_id,depends_on_id FROM project_task_dependency WHERE project_id=$1 ORDER BY task_id,depends_on_id`, [projectId]);
  const id = (v: unknown) => (v == null ? null : String(v));
  return {
    tasks: tasks.rows.map((t) => ({ id: String(t.id), title: t.title, description: t.description, priority: t.priority, weight: Number(t.weight), status: t.status, due: iso(t.due_at), milestoneId: id(t.milestone_id) })),
    milestones: milestones.rows.map((m) => ({ id: String(m.id), title: m.title, description: m.description, due: m.due ?? null })),
    items: items.rows.map((i) => ({ kind: i.kind, key: i.item_key, liveId: id(i.kind === "TASK" ? i.task_id : i.milestone_id), base: i.base })),
    deps: deps.rows.map((d) => ({ task: String(d.task_id), on: String(d.depends_on_id) })),
  };
}
/** Fingerprint of everything an approval would do. If the project changes in the meantime it differs, and the reviewer looks again. */
export const basisOf = (diff: Diff) => createHash("sha256").update(JSON.stringify([diff.items, diff.progress])).digest("hex").slice(0, 32);

type ImportRow = { id: string; project_id: string; plan_key: string; revision: number | null; status: string; stage: string | null; source_kind: string; source_name: string; proposal: Plan | null; review: Review; version: number; error: string | null; result: Record<string, number> | null; created_at: string; updated_at: string; applied_at: string | null; created_name: string | null; approved_name: string | null; has_text: boolean };
async function readImport(projectId: string, importId: string) {
  const { rows } = await pool.query<ImportRow>(
    `SELECT i.id,i.project_id,i.plan_key,i.revision,i.status,i.stage,i.source_kind,i.source_name,i.proposal,i.review,i.version,i.error,i.result,i.created_at,i.updated_at,i.applied_at,i.source_text IS NOT NULL AS has_text,
            c.name AS created_name, a.name AS approved_name
     FROM project_plan_import i LEFT JOIN "user" c ON c.id=i.created_by LEFT JOIN "user" a ON a.id=i.approved_by WHERE i.id=$1 AND i.project_id=$2`, [importKey(importId), projectId]);
  if (!rows[0]) throw new PlanError("Plan not found.", 404);
  return rows[0];
}

export type ReviewState = { issues: Issue[]; diff: Diff; basis: string };
async function reviewState(projectId: string, row: Pick<ImportRow, "plan_key" | "proposal" | "review">): Promise<ReviewState> {
  const plan = row.proposal!, diff = comparePlan(plan, await loadLive(pool, projectId, row.plan_key), row.review);
  return { issues: checkPlan(plan), diff, basis: basisOf(diff) };
}

/** A queue job that is gone (its worker died every time) must not leave the import "processing" forever. */
async function closeStalled(projectId: string) {
  await pool.query(`UPDATE project_plan_import i SET status='FAILED', stage=NULL, error='Preparing this plan stopped unexpectedly. Try again.', updated_at=now()
    WHERE i.project_id=$1 AND i.status='PROCESSING' AND i.updated_at < now() - interval '2 minutes'
      AND NOT EXISTS (SELECT 1 FROM intelligence_job j WHERE j.idempotency_key='plan:'||i.id AND j.status IN ('QUEUED','RUNNING'))`, [projectId]);
}

export async function listImports(projectId: string) {
  await closeStalled(projectId);
  const { rows } = await pool.query(`SELECT i.id,i.plan_key,i.revision,i.status,i.source_name,i.created_at,i.applied_at,c.name AS created_name,a.name AS approved_name
    FROM project_plan_import i LEFT JOIN "user" c ON c.id=i.created_by LEFT JOIN "user" a ON a.id=i.approved_by WHERE i.project_id=$1 AND i.status<>'CANCELLED' ORDER BY i.id DESC LIMIT 50`, [projectId]);
  return {
    aiAvailable: planningAvailable(),
    imports: rows.map((r) => ({ id: String(r.id), plan_key: String(r.plan_key), revision: r.revision == null ? null : Number(r.revision), status: String(r.status), source_name: String(r.source_name), created_at: iso(r.created_at)!, applied_at: iso(r.applied_at), created_name: (r.created_name as string | null) ?? null, approved_name: (r.approved_name as string | null) ?? null })),
  };
}
export type ImportList = Awaited<ReturnType<typeof listImports>>;

export async function getImport(projectId: string, importId: string) {
  await closeStalled(projectId);
  const row = await readImport(projectId, importId);
  const team = await pool.query(`SELECT u.id,u.name,(p.manager_id=u.id) AS manager FROM project_member m JOIN "user" u ON u.id=m.user_id JOIN app_user_role r ON r.user_id=u.id AND r.disabled_at IS NULL JOIN project p ON p.id=m.project_id WHERE m.project_id=$1 ORDER BY u.name,u.id`, [projectId]);
  // a queued job with a later start is waiting after a failed attempt
  const job = row.status === "PROCESSING" ? (await pool.query(`SELECT run_after > now() + interval '5 seconds' AS waiting FROM intelligence_job WHERE idempotency_key=$1 AND status='QUEUED' LIMIT 1`, [planJobKey(String(row.id))])).rows[0] : null;
  return {
    ...row, id: String(row.id), project_id: String(row.project_id), created_at: iso(row.created_at)!, updated_at: iso(row.updated_at)!, applied_at: iso(row.applied_at), waiting: Boolean(job?.waiting),
    members: team.rows.map((m) => ({ id: String(m.id), name: String(m.name), manager: Boolean(m.manager) })),
    state: row.status === "READY" ? await reviewState(projectId, row) : null,
  };
}
export type ImportDetail = Awaited<ReturnType<typeof getImport>>;

export async function sourceText(projectId: string, importId: string) {
  const { rows } = await pool.query(`SELECT source_text FROM project_plan_import WHERE id=$1 AND project_id=$2`, [importKey(importId), projectId]);
  if (!rows[0]) throw new PlanError("Plan not found.", 404);
  if (rows[0].source_text == null) throw new PlanError("The document's text is no longer kept.", 404);
  return String(rows[0].source_text);
}

/* ───────────── editing ───────────── */

/** Only choices the comparison knows; anything else in the request is refused rather than stored. */
export function parseReview(raw: unknown): Review {
  const r = (raw ?? {}) as Record<string, unknown>;
  const map = (v: unknown, ok: (x: string) => boolean) => {
    if (v === undefined) return {};
    const entries = v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v) : null;
    if (!entries || entries.length > 5000 || entries.some(([k, x]) => k.length > 120 || typeof x !== "string" || !ok(x))) throw new PlanError("These review choices can't be read.");
    return Object.fromEntries(entries) as Record<string, string>;
  };
  return {
    fields: map(r.fields, (x) => x === "plan" || x === "keep") as Review["fields"],
    items: map(r.items, (x) => ["create", "link", "skip", "delete", "keep"].includes(x)) as Review["items"],
    assignees: map(r.assignees, (x) => x.length > 0 && x.length <= 255),
  };
}

/** Saves the reviewer's edits. `version` is the one they started from: two people editing never overwrite each other silently. */
export async function saveProposal(projectId: string, importId: string, input: Record<string, unknown>) {
  await assertOpen(pool, projectId);
  const row = await readImport(projectId, importId);
  if (row.status !== "READY") throw new PlanError("This plan can no longer be edited.", 409);
  const parsed = parsePlan(input.plan), review = parseReview(input.review);
  if (parsed.errors) throw new PlanError("Some values can't be saved.", 422, { details: parsed.errors });
  if (parsed.plan.planKey !== row.plan_key) throw new PlanError("A plan's key can't be changed.");
  const saved = await pool.query(`UPDATE project_plan_import SET proposal=$3::jsonb, review=$4::jsonb, version=version+1, updated_at=now() WHERE id=$1 AND project_id=$2 AND status='READY' AND version=$5 RETURNING version`,
    [row.id, projectId, JSON.stringify(parsed.plan), JSON.stringify(review), Number(input.version) || 0]);
  if (!saved.rows[0]) throw new PlanError("Someone else changed this plan. Reload it to see their version.", 409);
  return { version: Number(saved.rows[0].version), state: await reviewState(projectId, { plan_key: row.plan_key, proposal: parsed.plan, review }) };
}

export async function cancelImport(projectId: string, importId: string) {
  const done = await pool.query(`UPDATE project_plan_import SET status='CANCELLED', stage=NULL, source_text=NULL, extracts='{}'::jsonb, updated_at=now() WHERE id=$1 AND project_id=$2 AND status IN ('PROCESSING','READY','FAILED') RETURNING id`, [importKey(importId), projectId]);
  if (!done.rows[0]) { await readImport(projectId, importId); throw new PlanError("This plan can no longer be cancelled.", 409); }
  await pool.query(`UPDATE intelligence_job SET status='CANCELLED', finished_at=now(), updated_at=now() WHERE idempotency_key=$1 AND status='QUEUED'`, [planJobKey(importId)]);
}

export async function retryImport(projectId: string, importId: string) {
  await assertOpen(pool, projectId);
  if (!planningAvailable()) throw new PlanError("The AI is not switched on. Import a structured JSON plan instead.", 503);
  const done = await pool.query(`UPDATE project_plan_import SET status='PROCESSING', stage='queued', error=NULL, updated_at=now() WHERE id=$1 AND project_id=$2 AND status='FAILED' AND source_text IS NOT NULL RETURNING id`, [importKey(importId), projectId]);
  if (!done.rows[0]) { await readImport(projectId, importId); throw new PlanError("This plan can't be tried again. Upload the document again.", 409); }
  await enqueue("PROJECT_PLAN", { payload: { importId }, idempotencyKey: planJobKey(importId), maxAttempts: 3 });
}
