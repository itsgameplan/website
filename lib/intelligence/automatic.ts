import { pool } from "@/lib/db";
import { automationOf, commentAllowed, threadAllowed } from "@/lib/intelligence/events";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { notifyProjectMembers } from "@/lib/intelligence/notify";
import { AUTO_TASKS_PER_DAY, similarTask, WORKING_STATUSES } from "@/lib/intelligence/policy";
import type { ReviewReason, SourceType } from "@/lib/intelligence/types";
import { insertTask, lockProject, log, notifyAssignee, ProjectError, transaction } from "@/lib/project-writes";

/**
 * Applies what the policy let through. Everything is checked again here, on locked rows, because minutes can pass between
 * the analysis and this: the task, its source, the suggestion's new state, the activity and the notifications are one
 * transaction. A worker that dies leaves all of it or none, and a second worker finds nothing left to do.
 */
type Db = Pick<typeof pool, "query">;
type Ready = { id: string; type: string; title: string; original_payload: unknown; target_id: string | null; event_id: string | null; source_type: SourceType; thread_id: string | null };
const json = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v) as Record<string, unknown>;

export async function applyAutomatic(projectId: string): Promise<{ applied: string[] }> {
  const { rows } = await pool.query<{ id: string }>(`SELECT id FROM ai_project_suggestion WHERE project_id=$1 AND status='PENDING' AND automatic='READY' ORDER BY id LIMIT 50`, [projectId]);
  const applied: string[] = [];
  for (const { id } of rows) if (await applyOne(projectId, String(id))) applied.push(String(id));
  return { applied };
}

async function applyOne(projectId: string, id: string) {
  try {
    return await transaction(async (db) => {
      // the project first, as every other writer of tasks does: two workers, or a person adding a task, take turns
      await lockProject(db, projectId);
      const { rows } = await db.query<Ready>(`SELECT id, type, title, original_payload, target_id, event_id, source_type, thread_id FROM ai_project_suggestion WHERE id=$1 AND status='PENDING' AND automatic='READY' FOR UPDATE`, [id]);
      const s = rows[0];
      if (!s) return false;
      const held = await stillAllowed(db, projectId, s);
      if (held) {
        await db.query(`UPDATE ai_project_suggestion SET automatic=NULL, review_reasons=$2, similar_task_id=COALESCE($3::bigint, similar_task_id), updated_at=now() WHERE id=$1`, [id, [held.reason], held.taskId ?? null]);
        return false;
      }
      const payload = json(s.original_payload), href = `/admin/projects/${projectId}?tab=tasks`;
      let taskId: string;
      if (s.type === "CREATE_TASK") {
        // never a deadline or a person: those are somebody's decision
        const task = await insertTask(db, projectId, { title: payload.title, description: payload.description, milestoneId: payload.milestoneId, priority: payload.priority, weight: payload.weight });
        taskId = task.id;
        await log(db, projectId, null, "task.created", { id: taskId, title: task.title, automatic: true, suggestionId: id });
        await notifyProjectMembers(projectId, "AI_TASK_CREATED", `Task created from a client message: ${task.title}`, href, { editorsOnly: true, db });
      } else {
        taskId = String(s.target_id);
        const { rows: t } = await db.query<{ title: string; assignee_id: string | null }>(`SELECT title, assignee_id FROM project_task WHERE id=$1 AND project_id=$2`, [taskId, projectId]);
        await log(db, projectId, null, "task.evidence_added", { id: taskId, title: t[0].title, automatic: true, suggestionId: id });
        // a client who asks again: the person on it should know, or whoever runs the project when nobody is
        await notifyProjectMembers(projectId, "AI_TASK_UPDATE", `The client wrote again about: ${t[0].title}`, href, t[0].assignee_id ? { onlyUserId: t[0].assignee_id, db } : { editorsOnly: true, db });
      }
      await addSource(db, projectId, taskId, { relation: s.type === "CREATE_TASK" ? "CREATED" : "EVIDENCE", sourceType: s.source_type, eventId: s.event_id, suggestionId: id, automatic: true });
      await db.query(`UPDATE ai_project_suggestion SET status='APPLIED', automatic='APPLIED', execution_result=$2::jsonb, executed_at=now(), updated_at=now() WHERE id=$1`,
        [id, JSON.stringify(s.type === "CREATE_TASK" ? { createdId: taskId, automatic: true } : { linkedId: taskId, automatic: true })]);
      return true;
    });
  } catch (error) {
    // the item itself can't be applied (a milestone that is gone, an archived project): a person looks at it. Anything else is retried by the job.
    if (!(error instanceof ProjectError)) throw error;
    await pool.query(`UPDATE ai_project_suggestion SET automatic=NULL, review_reasons='{PROJECT_NOT_ACTIVE}', updated_at=now() WHERE id=$1 AND status='PENDING' AND automatic='READY'`, [id]);
    return false;
  }
}

/** The rules that can change between analysis and action. */
async function stillAllowed(db: Db, projectId: string, s: Ready): Promise<{ reason: ReviewReason; taskId?: string } | null> {
  if (!intelligenceFlags().autoTasks) return { reason: "AUTO_SWITCHED_OFF" };
  if ((await automationOf(projectId, db)).mode !== "AUTO_CREATE_SAFE_TASKS") return { reason: "REVIEW_MODE" };
  const p = await db.query<{ status: string }>(`SELECT status FROM project WHERE id=$1`, [projectId]);
  if (!WORKING_STATUSES.includes(p.rows[0].status)) return { reason: "PROJECT_NOT_ACTIVE" };
  // the mailbox owner withdrew the email or the permission, or the comment was deleted
  const source = await db.query<{ ok: boolean }>(`SELECT CASE WHEN e.thread_id IS NOT NULL THEN ${threadAllowed("e.thread_id", "e.project_id")}
      WHEN e.comment_id IS NOT NULL THEN EXISTS (SELECT 1 FROM project_comment c JOIN project_automation pa ON pa.project_id=c.project_id WHERE c.id=e.comment_id AND ${commentAllowed}) ELSE true END AS ok
    FROM communication_event e WHERE e.id=$1 AND e.project_id=$2`, [s.event_id, projectId]);
  if (!source.rows[0]?.ok) return { reason: "NEEDS_DECISION" };
  const tasks = (await db.query<{ id: string; title: string; status: string }>(`SELECT id, title, status FROM project_task WHERE project_id=$1 AND (status<>'DONE' OR completed_at > now() - interval '90 days')`, [projectId])).rows.map((t) => ({ ...t, id: String(t.id) }));
  if (s.type === "LINK_TO_TASK") return tasks.some((t) => t.id === String(s.target_id) && t.status !== "DONE") ? null : { reason: "POSSIBLE_DUPLICATE" };
  // a task somebody (or another message) added in the meantime
  const twin = similarTask(String(json(s.original_payload).title), tasks);
  if (twin) return { reason: twin.task.status === "DONE" ? "REPORTED_AGAIN" : "POSSIBLE_DUPLICATE", taskId: twin.task.id };
  const today = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_project_suggestion WHERE project_id=$1 AND type='CREATE_TASK' AND automatic='APPLIED' AND executed_at > now() - interval '1 day'`, [projectId]);
  return today.rows[0].n >= AUTO_TASKS_PER_DAY ? { reason: "DAILY_LIMIT" } : null;
}

export type SourceLink = { relation: "CREATED" | "EVIDENCE"; sourceType: string; eventId: string | null; suggestionId: string | null; automatic: boolean };
/** Ties a task to the message behind it. The database refuses a second task for one suggestion, and one message twice on a task. */
export async function addSource(db: Db, projectId: string, taskId: string, s: SourceLink) {
  await db.query(`INSERT INTO project_task_source(project_id,task_id,relation,source_type,event_id,suggestion_id,automatic) VALUES($1,$2,$3,$4,$5,$6,$7)${s.relation === "EVIDENCE" ? " ON CONFLICT DO NOTHING" : ""}`,
    [projectId, taskId, s.relation, s.sourceType, s.eventId, s.suggestionId, s.automatic]);
}

/** A task an approved suggestion creates, with its source, in one transaction. */
export async function createFromSuggestion(projectId: string, suggestionId: string, input: Record<string, unknown>, actorId: string) {
  return transaction(async (db) => {
    await lockProject(db, projectId);
    const s = await db.query<{ event_id: string | null; source_type: string | null }>(`SELECT event_id, source_type FROM ai_project_suggestion WHERE id=$1 AND project_id=$2`, [suggestionId, projectId]);
    const task = await insertTask(db, projectId, input);
    await log(db, projectId, actorId, "task.created", { id: task.id, title: task.title, suggestionId });
    if (task.assignee && task.assignee !== actorId) await notifyAssignee(db, task.assignee, projectId, task.title);
    await addSource(db, projectId, task.id, { relation: "CREATED", sourceType: s.rows[0]?.source_type ?? "EMAIL", eventId: s.rows[0]?.event_id ?? null, suggestionId, automatic: false });
    return task.id;
  });
}

/**
 * Takes back a task a suggestion created, only while it is exactly as it was created: not edited, not started, not tied to
 * another message, and nothing waits for it. Otherwise somebody's work would go with it.
 */
export async function undoCreatedTask(projectId: string, taskId: string, actorId: string) {
  await transaction(async (db) => {
    await lockProject(db, projectId);
    const { rows } = await db.query<{ title: string }>(`DELETE FROM project_task t WHERE t.id=$1 AND t.project_id=$2 AND t.status='TODO' AND t.updated_at=t.created_at
      AND NOT EXISTS (SELECT 1 FROM project_task_source x WHERE x.task_id=t.id AND x.relation='EVIDENCE') AND NOT EXISTS (SELECT 1 FROM project_task_dependency d WHERE d.depends_on_id=t.id OR d.task_id=t.id) RETURNING t.title`, [taskId, projectId]);
    if (!rows[0]) throw new ProjectError("The task was changed, started or linked since it was created, so it stays. Change or delete it on the task board.", 409);
    await log(db, projectId, actorId, "task.deleted", { id: taskId, title: rows[0].title });
  });
}
