import "server-only";
import type { PoolClient } from "pg";
import { insertMilestone, insertTask, log, transaction } from "@/lib/projects";
import { checkPlan, findCycle } from "@/lib/planning/check";
import { comparePlan, milestoneValues, taskValues, type ItemDiff } from "@/lib/planning/diff";
import { PlanError } from "@/lib/planning/errors";
import { milestoneText, parsePlan, taskText, type Plan } from "@/lib/planning/format";
import { assertOpen, basisOf, importKey, loadLive } from "@/lib/planning/store";

export type ApplyResult = { revision: number; milestones: number; tasks: number; updated: number; deleted: number; dependencies: number; unassigned: number; openQuestions: number };

/**
 * Carries out an approved plan: everything or nothing, and once. The project row is locked first, then the import row, so a second click, tab or approver waits and then gets the first one's result.
 */
export async function approveImport(projectId: string, importId: string, input: { version?: unknown; basis?: unknown }, actor: string): Promise<ApplyResult> {
  return transaction(async (client) => {
    const held = await client.query(`SELECT 1 FROM project WHERE id=$1 AND archived=false FOR NO KEY UPDATE`, [projectId]);
    if (!held.rows[0]) throw new PlanError("Project not found.", 404);
    const { rows } = await client.query(`SELECT plan_key,status,proposal,review,version,result FROM project_plan_import WHERE id=$1 AND project_id=$2 FOR UPDATE`, [importKey(importId), projectId]);
    const row = rows[0];
    if (!row) throw new PlanError("Plan not found.", 404);
    if (row.status === "APPLIED") return row.result as ApplyResult;
    if (row.status !== "READY") throw new PlanError("This plan is not ready to approve.", 409);
    await assertOpen(client, projectId);
    if (Number(input.version) !== Number(row.version)) throw new PlanError("This plan was changed after you opened it. Check the new version, then approve it.", 409);
    const parsed = parsePlan(row.proposal);
    if (parsed.errors) throw new PlanError("This plan has errors.", 422, { details: parsed.errors });
    const plan = parsed.plan, errors = checkPlan(plan).filter((i) => i.level === "error");
    if (errors.length) throw new PlanError("Fix the errors in this plan before approving it.", 422, { details: errors.map((i) => i.message) });
    // Task edits lock only their task: hold them all before comparing, so nothing changes between the comparison and the write.
    // Milestones first, as deleting one does. "NO KEY" lets those edits finish their foreign key checks, so nobody waits in a circle.
    await client.query(`SELECT id FROM project_milestone WHERE project_id=$1 ORDER BY id FOR NO KEY UPDATE`, [projectId]);
    await client.query(`SELECT id FROM project_task WHERE project_id=$1 ORDER BY id FOR UPDATE`, [projectId]);
    const diff = comparePlan(plan, await loadLive(client, projectId, row.plan_key), row.review);
    if (basisOf(diff) !== input.basis) throw new PlanError("The project changed while you were reviewing. Check the refreshed comparison, then approve again.", 409);
    const result = await carryOut(client, projectId, importId, row.plan_key, plan, diff.items, (row.review?.assignees ?? {}) as Record<string, string>, actor);
    await client.query(`UPDATE project_plan_import SET status='APPLIED', revision=$3, result=$4::jsonb, approved_by=$5, applied_at=now(), updated_at=now() WHERE id=$1 AND project_id=$2`, [importId, projectId, result.revision, JSON.stringify(result), actor]);
    await log(client, projectId, actor, "plan.approved", { importId, planKey: row.plan_key, ...result });
    return result;
  });
}

async function carryOut(client: PoolClient, projectId: string, importId: string, planKey: string, plan: Plan, items: ItemDiff[], assignees: Record<string, string>, actor: string): Promise<ApplyResult> {
  const revision = Number((await client.query(`SELECT COALESCE(max(revision),0)+1 AS n FROM project_plan_import WHERE project_id=$1 AND plan_key=$2 AND status='APPLIED'`, [projectId, planKey])).rows[0].n);
  const milestones = new Map(plan.milestones.map((m) => [m.key, m])), tasks = new Map(plan.tasks.map((t) => [t.key, t]));
  const ids = { MILESTONE: new Map<string, string>(), TASK: new Map<string, string>() };
  for (const i of items) if (i.liveId && i.action !== "create") ids[i.kind].set(i.key, i.liveId);
  const of = (kind: ItemDiff["kind"], action: ItemDiff["action"]) => items.filter((i) => i.kind === kind && i.action === action);
  const taken = (i: ItemDiff) => Object.fromEntries(i.changes.filter((c) => c.use === "plan").map((c) => [c.field, c.to]));
  const milestoneId = (key: string | null) => (key ? ids.MILESTONE.get(key) ?? null : null);

  for (const i of of("MILESTONE", "create")) {
    const m = milestones.get(i.key)!;
    ids.MILESTONE.set(i.key, (await insertMilestone(client, projectId, { title: m.title, description: milestoneText(m), dueDate: m.dueDate })).id);
  }
  for (const i of of("MILESTONE", "update")) {
    const v = taken(i), m = milestones.get(i.key)!;
    await client.query(`UPDATE project_milestone SET title=CASE WHEN $3::boolean THEN $4::text ELSE title END, description=CASE WHEN $5::boolean THEN $6::text ELSE description END, due_date=CASE WHEN $7::boolean THEN $8::date ELSE due_date END, updated_at=now() WHERE id=$1 AND project_id=$2`,
      [i.liveId, projectId, "title" in v, m.title, "description" in v, milestoneText(m), "due" in v, m.dueDate]);
  }

  const assigned = new Map<string, number>();
  let unassigned = 0;
  for (const i of of("TASK", "create")) {
    const t = tasks.get(i.key)!;
    // insertTask refuses anyone who is not a member of this project
    const made = await insertTask(client, projectId, { title: t.title, description: taskText(t), priority: t.priority, weight: t.weight, dueAt: t.dueAt, status: "TODO", assigneeId: assignees[i.key] || null, milestoneId: milestoneId(t.milestoneKey) });
    ids.TASK.set(i.key, made.id);
    if (made.assignee) assigned.set(made.assignee, (assigned.get(made.assignee) ?? 0) + 1); else unassigned++;
  }
  for (const i of of("TASK", "update")) {
    const v = taken(i), t = tasks.get(i.key)!, set = (f: string) => f in v;
    await client.query(`UPDATE project_task SET title=CASE WHEN $3::boolean THEN $4::text ELSE title END, description=CASE WHEN $5::boolean THEN $6::text ELSE description END, priority=CASE WHEN $7::boolean THEN $8::text ELSE priority END,
      weight=CASE WHEN $9::boolean THEN $10::int ELSE weight END, due_at=CASE WHEN $11::boolean THEN $12::timestamptz ELSE due_at END, milestone_id=CASE WHEN $13::boolean THEN $14::bigint ELSE milestone_id END, updated_at=now() WHERE id=$1 AND project_id=$2`,
    [i.liveId, projectId, set("title"), t.title, set("description"), taskText(t), set("priority"), t.priority, set("weight"), t.weight, set("due"), v.due ?? null, set("milestone"), milestoneId(t.milestoneKey)]);
  }

  // dependencies of the tasks whose list comes from the plan; those of other tasks, and links to work outside the plan, stay
  let dependencies = 0;
  const planIds = items.filter((i) => i.kind === "TASK").flatMap((i) => ids.TASK.get(i.key) ?? []);
  for (const i of items) {
    const t = i.kind === "TASK" ? tasks.get(i.key) : undefined, own = t && ids.TASK.get(i.key);
    const changed = i.changes.some((c) => c.field === "dependencies" && c.use === "plan");
    if (!t || !own || (i.action !== "create" && i.action !== "link" && !changed)) continue;
    const on = [...new Set(t.dependsOn)].flatMap((k) => ids.TASK.get(k) ?? []).filter((x) => x !== own);
    if (changed) await client.query(`DELETE FROM project_task_dependency WHERE task_id=$1 AND project_id=$2 AND depends_on_id = ANY($3::bigint[]) AND NOT (depends_on_id = ANY($4::bigint[]))`, [own, projectId, planIds, on]);
    for (const d of on) dependencies += (await client.query(`INSERT INTO project_task_dependency(project_id,task_id,depends_on_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING task_id`, [projectId, own, d])).rows.length;
  }

  for (const i of items) {
    if (i.action !== "delete") continue;
    // a deleted milestone's tasks stay, without a milestone; a finished task is never deleted
    if (i.kind === "TASK") await client.query(`DELETE FROM project_task WHERE id=$1 AND project_id=$2 AND status<>'DONE'`, [i.liveId, projectId]);
    else await client.query(`DELETE FROM project_milestone WHERE id=$1 AND project_id=$2`, [i.liveId, projectId]);
    await client.query(`DELETE FROM project_plan_item WHERE project_id=$1 AND plan_key=$2 AND kind=$3 AND item_key=$4`, [projectId, planKey, i.kind, i.key]);
  }

  // together with work from other plans the links could still close a circle
  const edges = new Map<string, string[]>();
  for (const d of (await client.query(`SELECT task_id,depends_on_id FROM project_task_dependency WHERE project_id=$1`, [projectId])).rows) edges.set(String(d.task_id), [...(edges.get(String(d.task_id)) ?? []), String(d.depends_on_id)]);
  if (findCycle(edges)) throw new PlanError("With the tasks already in this project, the dependencies would form a circle. Remove one of them.", 422);

  // what the plan says now is the base the next revision is compared with
  for (const i of items) {
    const m = i.kind === "MILESTONE" ? milestones.get(i.key) : undefined, t = i.kind === "TASK" ? tasks.get(i.key) : undefined;
    if (!m && !t) continue;
    const live = ids[i.kind].get(i.key) ?? null;
    const details = t ? { ownerRole: t.ownerRole, acceptanceCriteria: t.acceptanceCriteria, sourceRefs: t.sourceRefs, basis: t.basis } : { objective: m!.objective, acceptanceCriteria: m!.acceptanceCriteria, sourceRefs: m!.sourceRefs };
    await client.query(`INSERT INTO project_plan_item(project_id,plan_key,kind,item_key,milestone_id,task_id,import_id,base,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb)
      ON CONFLICT (project_id,plan_key,kind,item_key) DO UPDATE SET milestone_id=EXCLUDED.milestone_id, task_id=EXCLUDED.task_id, import_id=EXCLUDED.import_id, base=EXCLUDED.base, details=EXCLUDED.details, updated_at=now()`,
    [projectId, planKey, i.kind, i.key, m ? live : null, t ? live : null, importId, JSON.stringify(t ? taskValues(t) : milestoneValues(m!)), JSON.stringify(details)]);
  }

  // one notification per person, not one per task
  for (const [user, count] of assigned) if (user !== actor) await client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href) SELECT $1,p.id,'TASK_ASSIGNMENT',$3||p.title,'/admin/projects/'||p.id||'?tab=tasks' FROM project p WHERE p.id=$2`, [user, projectId, count === 1 ? "Task assigned on " : `${count} tasks assigned on `]);
  const n = (f: (i: ItemDiff) => boolean) => items.filter(f).length;
  return { revision, milestones: of("MILESTONE", "create").length, tasks: of("TASK", "create").length, updated: n((i) => i.action === "update"), deleted: n((i) => i.action === "delete"), dependencies, unassigned, openQuestions: plan.openQuestions.length };
}
