import type { PoolClient } from "pg";
import { pool } from "@/lib/db";

/**
 * The building blocks of project writes: input checks, the project lock, activity, and inserting one milestone or task
 * inside the caller's transaction. Apart from lib/projects.ts because the background worker, which runs outside Next,
 * creates tasks too and can't load a server-only file. Access is checked by the caller.
 */
export class ProjectError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export const taskStatuses = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"] as const;
export const priorities = ["LOW", "NORMAL", "HIGH"] as const;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export const idPattern = /^[1-9]\d*$/;

export function required(value: unknown, name: string, max = 160) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new ProjectError(`${name} is required (maximum ${max} characters).`);
  return value.trim();
}
export function optional(value: unknown, max: number) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > max) throw new ProjectError(`Text must be ${max} characters or shorter.`);
  return value.trim();
}
export function choice<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  if (value == null || value === "") return fallback;
  if (typeof value !== "string" || !allowed.includes(value as T)) throw new ProjectError("Invalid status or priority.");
  return value as T;
}
export function date(value: unknown) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !datePattern.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) throw new ProjectError("Use a valid YYYY-MM-DD date.");
  return value;
}

export function projectId(value: unknown) {
  if (typeof value !== "string" || !idPattern.test(value)) throw new ProjectError("Invalid project ID.", 404);
  return value;
}

/** The value for `a` (camelCase) or `b` (snake_case) in the input; undefined when neither was sent (null and "" count as sent). */
export const pick = (input: Record<string, unknown>, a: string, b: string) => input[a] !== undefined ? input[a] : input[b];

export async function log(client: PoolClient, id: string | number, actor: string | null, action: string, metadata: Record<string,unknown> = {}) {
  await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,$3,$4)`, [id,actor,action,JSON.stringify(metadata)]);
}
/** Runs `work` in one transaction on its own connection; any error rolls everything back. */
export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

/** Locks the (not archived) project row for the rest of the transaction, so concurrent writes to it queue up. */
export async function lockProject(client: PoolClient, id: string) {
  const found = await client.query(`SELECT id FROM project WHERE id=$1 AND archived=false FOR UPDATE`, [id]);
  if (!found.rowCount) throw new ProjectError("Project not found.", 404);
}

export function parseMilestone(input: Record<string,unknown>) {
  return { title:required(input.title,"Title"), description:optional(input.description,2000)??"", due:date(pick(input,"dueDate","due_date")) };
}
/** One new milestone, last in the list, inside the caller's transaction (the project must already be locked). */
export async function insertMilestone(client: PoolClient, id: string, input: Record<string,unknown>) {
  const m=parseMilestone(input);
  const result=await client.query<{id:string}>(`INSERT INTO project_milestone(project_id,title,description,due_date,position) VALUES($1,$2,$3,$4,COALESCE((SELECT max(position)+1 FROM project_milestone WHERE project_id=$1),0)) RETURNING id`,[id,m.title,m.description,m.due]);
  return { id:String(result.rows[0].id), title:m.title };
}

export function taskWeight(value: unknown) {
  const weight = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isInteger(weight)||weight<1||weight>1000) throw new ProjectError("Weight must be a whole number from 1 to 1000.");
  return weight;
}
/** A task's due date: "" / null clears it; YYYY-MM-DD is stored as that day at UTC midnight, so it never shifts a day; or an ISO timestamp. */
export function taskDue(value: unknown) {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new ProjectError("Invalid task due date.");
  if (datePattern.test(value)) return `${date(value)}T00:00:00.000Z`;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) throw new ProjectError("Invalid task due date.");
  return new Date(parsed).toISOString();
}
export async function assigneeOk(client: PoolClient, id: string, assignee: unknown) {
  if (typeof assignee!=="string" || !(await client.query(`SELECT 1 FROM project_member WHERE project_id=$1 AND user_id=$2`,[id,assignee])).rowCount) throw new ProjectError("Assignee must be a project member.");
}
export async function milestoneOk(client: PoolClient, id: string, milestone: unknown) {
  if (!idPattern.test(String(milestone)) || !(await client.query(`SELECT 1 FROM project_milestone WHERE project_id=$1 AND id=$2`,[id,milestone])).rowCount) throw new ProjectError("Milestone not found.");
}
export const notifyAssignee = (client: PoolClient, assignee: string, id: string, title: string) =>
  client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href) VALUES($1,$2,'TASK_ASSIGNMENT',$3,$4)`,[assignee,id,`Task assigned: ${title}`,`/admin/projects/${id}?tab=tasks`]);

export function parseTask(input: Record<string,unknown>) {
  return {
    title:required(input.title,"Title"), assignee:pick(input,"assigneeId","assignee_id")||null, milestone:pick(input,"milestoneId","milestone_id")||null,
    weight:input.weight===undefined?1:taskWeight(input.weight), due:taskDue(pick(input,"dueAt","due_at")),
    status:choice(input.status,taskStatuses,"TODO"), priority:choice(input.priority,priorities,"NORMAL"), description:optional(input.description,3000)??"",
  };
}
/** One new task inside the caller's transaction (the project must already be locked). Logging and notifying are the caller's. */
export async function insertTask(client: PoolClient, id: string, input: Record<string,unknown>) {
  const t=parseTask(input);
  if (t.assignee) await assigneeOk(client,id,t.assignee);
  if (t.milestone) await milestoneOk(client,id,t.milestone);
  const result=await client.query<{id:string}>(`INSERT INTO project_task(project_id,milestone_id,title,description,assignee_id,status,priority,due_at,weight,completed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $6='DONE' THEN now() ELSE NULL END) RETURNING id`,[id,t.milestone,t.title,t.description,t.assignee,t.status,t.priority,t.due,t.weight]);
  return { id:String(result.rows[0].id), title:t.title, assignee:t.assignee as string|null };
}
