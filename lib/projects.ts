import "server-only";
import { pool } from "@/lib/db";
import type { PoolClient } from "pg";
import { PROJECT_ICON_IDS } from "@/lib/project-icons";

export class ProjectError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const statuses = ["PLANNED", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"] as const;
const taskStatuses = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"] as const;
const priorities = ["LOW", "NORMAL", "HIGH"] as const;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const idPattern = /^[1-9]\d*$/;

function required(value: unknown, name: string, max = 160) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new ProjectError(`${name} is required (maximum ${max} characters).`);
  return value.trim();
}
function optional(value: unknown, max: number) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > max) throw new ProjectError(`Text must be ${max} characters or shorter.`);
  return value.trim();
}
function choice<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  if (value == null || value === "") return fallback;
  if (typeof value !== "string" || !allowed.includes(value as T)) throw new ProjectError("Invalid status or priority.");
  return value as T;
}
function date(value: unknown) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !datePattern.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) throw new ProjectError("Use a valid YYYY-MM-DD date.");
  return value;
}
function dbDate(value: unknown) { return value instanceof Date ? value.toISOString().slice(0,10) : value; }
function url(value: unknown) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > 2048) throw new ProjectError("Use a full http(s) URL.");
  try { const parsed = new URL(value); if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) throw Error(); return parsed.toString(); }
  catch { throw new ProjectError("Use a full http(s) URL."); }
}
function projectId(value: unknown) {
  if (typeof value !== "string" || !idPattern.test(value)) throw new ProjectError("Invalid project ID.", 404);
  return value;
}
function userIds(value: unknown) {
  if (value == null) return [] as string[];
  if (!Array.isArray(value) || value.length > 100 || value.some(id => typeof id !== "string" || !id || id.length > 255)) throw new ProjectError("Invalid team members.");
  return [...new Set(value)] as string[];
}
function toProject(row: Record<string, unknown>) {
  return { ...row, id: Number(row.id), task_count: Number(row.task_count ?? 0), progress: row.progress == null ? null : Number(row.progress), team: row.team ?? [] };
}
const projectSelect = `SELECT p.*, COALESCE(t.task_count,0) task_count, t.progress,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',u.id,'name',u.name,'email',u.email) ORDER BY u.name)
    FROM project_member pm JOIN "user" u ON u.id=pm.user_id WHERE pm.project_id=p.id),'[]'::jsonb) team
  FROM project p LEFT JOIN LATERAL (
    SELECT count(*) task_count,
      CASE WHEN count(*)=0 THEN NULL ELSE round(100.0*sum(CASE WHEN status='DONE' THEN weight ELSE 0 END)/sum(weight)) END progress
    FROM project_task WHERE project_id=p.id
  ) t ON true`;

export async function listProjects(userId: string, role: string, query: URLSearchParams) {
  const page = Math.max(1, Math.min(100000, Number(query.get("page")) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(query.get("pageSize")) || 20));
  const search = (query.get("search") ?? "").trim().slice(0, 160);
  const status = query.get("status") || null;
  if (status && !statuses.includes(status as typeof statuses[number])) throw new ProjectError("Invalid project status.");
  const memberId=query.get("memberId")?.trim() || null;
  if (memberId && memberId.length>255) throw new ProjectError("Invalid team member.");
  const dueFrom=date(query.get("dueFrom")), dueTo=date(query.get("dueTo"));
  if (dueFrom && dueTo && dueTo<dueFrom) throw new ProjectError("Due date range is invalid.");
  const sort = query.get("sort") ?? "updated";
  const orders: Record<string,string> = { updated: "p.updated_at DESC", due: "p.due_date ASC NULLS LAST", title: "p.title ASC", status: "p.status ASC" };
  if (!orders[sort]) throw new ProjectError("Invalid project sort.");
  const values: unknown[] = [userId, ["OWNER","ADMIN"].includes(role), `%${search}%`, status ?? null, memberId,dueFrom,dueTo,pageSize,(page-1)*pageSize];
  const where = `WHERE p.archived=false AND ($2::boolean OR EXISTS (SELECT 1 FROM project_member my WHERE my.project_id=p.id AND my.user_id=$1)) AND ($3='%%' OR p.title ILIKE $3 OR p.client_name ILIKE $3 OR p.slug ILIKE $3) AND ($4::text IS NULL OR p.status=$4) AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM project_member tm WHERE tm.project_id=p.id AND tm.user_id=$5)) AND ($6::date IS NULL OR p.due_date >= $6) AND ($7::date IS NULL OR p.due_date <= $7)`;
  const [count, rows] = await Promise.all([
    pool.query<{ count: string }>(`SELECT count(*) FROM project p ${where}`, values.slice(0,7)),
    pool.query(`${projectSelect} ${where} ORDER BY ${orders[sort]}, p.id DESC LIMIT $8 OFFSET $9`, values),
  ]);
  return { projects: rows.rows.map(toProject), total: Number(count.rows[0].count), page, pageSize };
}

export async function getProject(id: string) {
  const valid = projectId(id);
  const project = await pool.query(`${projectSelect} WHERE p.id=$1 AND p.archived=false`, [valid]);
  if (!project.rows[0]) throw new ProjectError("Project not found.", 404);
  const [members, tasks, milestones, activity] = await Promise.all([
    pool.query(`SELECT u.id,u.name,u.email,pm.can_edit,pm.can_view_finance,pm.joined_at FROM project_member pm JOIN "user" u ON u.id=pm.user_id WHERE pm.project_id=$1 ORDER BY u.name`, [valid]),
    pool.query(`SELECT t.*,u.name assignee_name FROM project_task t LEFT JOIN "user" u ON u.id=t.assignee_id WHERE t.project_id=$1 ORDER BY t.created_at DESC`, [valid]),
    pool.query(`SELECT m.*, count(t.id)::int task_count, count(t.id) FILTER (WHERE t.status='DONE')::int done_count FROM project_milestone m LEFT JOIN project_task t ON t.milestone_id=m.id WHERE m.project_id=$1 GROUP BY m.id ORDER BY m.position,m.id`, [valid]),
    pool.query(`SELECT a.*,u.name actor_name FROM project_activity a LEFT JOIN "user" u ON u.id=a.actor_id WHERE a.project_id=$1 ORDER BY a.created_at DESC LIMIT 50`, [valid]),
  ]);
  return { project: toProject(project.rows[0]), members: members.rows, tasks: tasks.rows.map(t => ({...t,id:Number(t.id),project_id:Number(t.project_id),milestone_id:t.milestone_id == null ? null : Number(t.milestone_id)})), milestones: milestones.rows.map(m => ({...m,id:Number(m.id),project_id:Number(m.project_id)})), activity:activity.rows.map(a=>({...a,id:Number(a.id)})) };
}

async function log(client: PoolClient, id: string | number, actor: string, action: string, metadata: Record<string,unknown> = {}) {
  await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,$3,$4)`, [id,actor,action,JSON.stringify(metadata)]);
}
async function members(client: PoolClient, id: string | number, ids: string[]) {
  if (ids.length) {
    const found = await client.query<{id:string}>(`SELECT u.id FROM "user" u JOIN app_user_role r ON r.user_id=u.id AND r.disabled_at IS NULL WHERE u.id=ANY($1::text[])`, [ids]);
    if (found.rowCount !== ids.length) throw new ProjectError("One or more team members do not exist.");
  }
  await client.query(`DELETE FROM project_member WHERE project_id=$1 AND NOT (user_id=ANY($2::text[]))`, [id,ids]);
  for (const userId of ids) await client.query(`INSERT INTO project_member(project_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [id,userId]);
}
export async function createProject(input: Record<string,unknown>, actor: string) {
  const title = required(input.title,"Title");
  const clientName = required(input.clientName ?? input.client_name,"Client");
  const slug = required(input.slug ?? title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""),"Project code",80).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new ProjectError("Project code must use letters, numbers and hyphens.");
  const start = date(input.startDate ?? input.start_date), due = date(input.dueDate ?? input.due_date);
  if (start && due && due < start) throw new ProjectError("Due date must follow start date.");
  const team = userIds(input.memberIds ?? input.member_ids);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const created = await client.query<{id:string}>(`INSERT INTO project(slug,title,client_name,description,status,priority,start_date,due_date,staging_url,production_url,created_by,icon)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`, [slug,title,clientName,optional(input.description,5000) ?? "",choice(input.status,statuses,"PLANNED"),choice(input.priority,priorities,"NORMAL"),start,due,url(input.stagingUrl ?? input.staging_url),url(input.productionUrl ?? input.production_url),actor,choice(input.icon,PROJECT_ICON_IDS,"folder")]);
    const id=created.rows[0].id;
    await client.query(`INSERT INTO project_financial_summary(project_id,currency) VALUES($1,'EGP') ON CONFLICT DO NOTHING`, [id]);
    await members(client,id,[...new Set([...team,actor])]);
    await client.query(`UPDATE project_member SET can_edit=true WHERE project_id=$1 AND user_id=$2`,[id,actor]);
    await client.query(`INSERT INTO project_financial_summary(project_id,currency) VALUES($1,'EGP') ON CONFLICT DO NOTHING`,[id]);
    await log(client,id,actor,"project.created");
    await client.query("COMMIT");
    return Number(id);
  } catch(error) { await client.query("ROLLBACK"); if ((error as {code?:string}).code==="23505") throw new ProjectError("Project code already exists.",409); throw error; }
  finally { client.release(); }
}

export async function updateProject(id: string, input: Record<string,unknown>, actor: string) {
  const valid=projectId(id);
  const current=await pool.query(`SELECT * FROM project WHERE id=$1 AND archived=false`,[valid]);
  if (!current.rows[0]) throw new ProjectError("Project not found.",404);
  const p=current.rows[0];
  const start=date(input.startDate !== undefined ? input.startDate : input.start_date !== undefined ? input.start_date : dbDate(p.start_date));
  const due=date(input.dueDate !== undefined ? input.dueDate : input.due_date !== undefined ? input.due_date : dbDate(p.due_date));
  if (start && due && due < start) throw new ProjectError("Due date must follow start date.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`UPDATE project SET title=$2,client_name=$3,description=$4,status=$5,priority=$6,start_date=$7,due_date=$8,staging_url=$9,production_url=$10,icon=$11,completed_at=CASE WHEN $5='COMPLETED' THEN COALESCE(completed_at,now()) ELSE NULL END,updated_at=now() WHERE id=$1`,[valid,input.title===undefined?p.title:required(input.title,"Title"),input.clientName===undefined&&input.client_name===undefined?p.client_name:required(input.clientName??input.client_name,"Client"),input.description===undefined?p.description:optional(input.description,5000)??"",choice(input.status,statuses,p.status),choice(input.priority,priorities,p.priority),start,due,input.stagingUrl===undefined&&input.staging_url===undefined?p.staging_url:url(input.stagingUrl??input.staging_url),input.productionUrl===undefined&&input.production_url===undefined?p.production_url:url(input.productionUrl??input.production_url),choice(input.icon,PROJECT_ICON_IDS,p.icon || "folder")]);
    if (input.memberIds!==undefined || input.member_ids!==undefined) await members(client,valid,userIds(input.memberIds??input.member_ids));
    await log(client,valid,actor,"project.updated");
    await client.query("COMMIT");
  } catch(error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

export async function archiveProject(id: string, actor: string) {
  const valid=projectId(id); const client=await pool.connect();
  try { await client.query("BEGIN"); const result=await client.query(`UPDATE project SET archived=true,updated_at=now() WHERE id=$1 AND archived=false`,[valid]); if (!result.rowCount) throw new ProjectError("Project not found.",404); await log(client,valid,actor,"project.archived"); await client.query("COMMIT"); }
  catch(error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

export async function setProjectMember(id: string, input: Record<string,unknown>, actor: string, actorRole: string) {
  const valid=projectId(id), userId=required(input.userId,"Member ID",255);
  const requestedEdit=input.canEdit===true;
  const requestedFinance=input.canViewFinance===true;
  if (input.canViewFinance!==undefined && !["OWNER","ADMIN"].includes(actorRole)) throw new ProjectError("Only admins can change financial access.",403);
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const found=await client.query<{role:string}>(`SELECT r.role FROM "user" u JOIN app_user_role r ON r.user_id=u.id AND r.disabled_at IS NULL WHERE u.id=$1`,[userId]);
    if (!found.rowCount) throw new ProjectError("Member not found.",404);
    if (requestedFinance && found.rows[0].role!=="PROJECT_MANAGER") throw new ProjectError("Only project managers can receive a finance grant.");
    const project=await client.query(`SELECT 1 FROM project WHERE id=$1 AND archived=false`,[valid]);
    if (!project.rowCount) throw new ProjectError("Project not found.",404);
    const existing=await client.query<{can_view_finance:boolean;can_edit:boolean}>(`SELECT can_view_finance,can_edit FROM project_member WHERE project_id=$1 AND user_id=$2`,[valid,userId]);
    const canEdit=input.canEdit===undefined ? (existing.rows[0]?.can_edit ?? false) : requestedEdit;
    const canViewFinance=input.canViewFinance===undefined ? (existing.rows[0]?.can_view_finance ?? false) : requestedFinance;
    await client.query(`INSERT INTO project_member(project_id,user_id,can_edit,can_view_finance) VALUES($1,$2,$3,$4)
      ON CONFLICT(project_id,user_id) DO UPDATE SET can_edit=excluded.can_edit,can_view_finance=excluded.can_view_finance`,[valid,userId,canEdit,canViewFinance]);
    await log(client,valid,actor,"member.assigned",{userId,canEdit,canViewFinance});
    await client.query("COMMIT");
  } catch(error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}
export async function removeProjectMember(id: string, userId: string, actor: string) {
  const valid=projectId(id);
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const result=await client.query(`DELETE FROM project_member WHERE project_id=$1 AND user_id=$2`,[valid,userId]);
    if (!result.rowCount) throw new ProjectError("Member not found.",404);
    await log(client,valid,actor,"member.removed",{userId});
    await client.query("COMMIT");
  } catch(error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

export async function addMilestone(id: string, input: Record<string,unknown>, actor: string) {
  const valid=projectId(id), title=required(input.title,"Title");
  const result=await pool.query<{id:string}>(`INSERT INTO project_milestone(project_id,title,description,due_date,position) SELECT id,$2,$3,$4,COALESCE((SELECT max(position)+1 FROM project_milestone WHERE project_id=$1),0) FROM project WHERE id=$1 AND archived=false RETURNING id`,[valid,title,optional(input.description,2000)??"",date(input.dueDate??input.due_date)]);
  if (!result.rows[0]) throw new ProjectError("Project not found.",404);
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'milestone.created',$3)`,[valid,actor,JSON.stringify({id:result.rows[0].id,title})]);
  return Number(result.rows[0].id);
}
export async function updateMilestone(id: string, milestoneId: string, input: Record<string,unknown>, actor: string) {
  const valid=projectId(id); if (!idPattern.test(milestoneId)) throw new ProjectError("Milestone not found.",404);
  const current=await pool.query(`SELECT * FROM project_milestone WHERE id=$1 AND project_id=$2`,[milestoneId,valid]); if (!current.rows[0]) throw new ProjectError("Milestone not found.",404);
  const m=current.rows[0];
  await pool.query(`UPDATE project_milestone SET title=$3,description=$4,due_date=$5,updated_at=now() WHERE id=$1 AND project_id=$2`,[milestoneId,valid,input.title===undefined?m.title:required(input.title,"Title"),input.description===undefined?m.description:optional(input.description,2000)??"",input.dueDate===undefined&&input.due_date===undefined?m.due_date:date(input.dueDate??input.due_date)]);
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'milestone.updated',$3)`,[valid,actor,JSON.stringify({id:milestoneId})]);
}
export async function deleteMilestone(id: string, milestoneId: string, actor: string) {
  const valid=projectId(id); if (!idPattern.test(milestoneId)) throw new ProjectError("Milestone not found.",404);
  const result=await pool.query(`DELETE FROM project_milestone WHERE id=$1 AND project_id=$2`,[milestoneId,valid]); if (!result.rowCount) throw new ProjectError("Milestone not found.",404);
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'milestone.deleted',$3)`,[valid,actor,JSON.stringify({id:milestoneId})]);
}
export async function addTask(id: string, input: Record<string,unknown>, actor: string) {
  const valid=projectId(id), title=required(input.title,"Title");
  const assignee=input.assigneeId??input.assignee_id??null, milestone=input.milestoneId??input.milestone_id??null;
  if (assignee && (typeof assignee!=="string" || !(await pool.query(`SELECT 1 FROM project_member WHERE project_id=$1 AND user_id=$2`,[valid,assignee])).rowCount)) throw new ProjectError("Assignee must be a project member.");
  if (milestone && (!idPattern.test(String(milestone)) || !(await pool.query(`SELECT 1 FROM project_milestone WHERE project_id=$1 AND id=$2`,[valid,milestone])).rowCount)) throw new ProjectError("Milestone not found.");
  const weight=input.weight===undefined?1:Number(input.weight); if (!Number.isInteger(weight)||weight<1||weight>1000) throw new ProjectError("Weight must be 1 to 1000.");
  const due=input.dueAt??input.due_at??null; if (due && (typeof due!=="string" || Number.isNaN(Date.parse(due)))) throw new ProjectError("Invalid task due date.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const status=choice(input.status,taskStatuses,"TODO");
    const result=await client.query<{id:string}>(`INSERT INTO project_task(project_id,milestone_id,title,description,assignee_id,status,priority,due_at,weight,completed_at) SELECT id,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $6='DONE' THEN now() ELSE NULL END FROM project WHERE id=$1 AND archived=false RETURNING id`,[valid,milestone,title,optional(input.description,3000)??"",assignee,status,choice(input.priority,priorities,"NORMAL"),due,weight]);
    if (!result.rows[0]) throw new ProjectError("Project not found.",404);
    await log(client,valid,actor,"task.created",{id:result.rows[0].id,title});
    if (assignee && assignee!==actor) await client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href) VALUES($1,$2,'TASK_ASSIGNMENT',$3,$4)`,[assignee,valid,`Task assigned: ${title}`,`/admin/projects/${valid}?tab=tasks`]);
    await client.query("COMMIT");
    return Number(result.rows[0].id);
  } catch(error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}
export async function updateTask(id: string, taskId: string, input: Record<string,unknown>, actor: string, assignedOnly = false) {
  const valid=projectId(id); if (!idPattern.test(taskId)) throw new ProjectError("Task not found.",404);
  const current=await pool.query(`SELECT * FROM project_task WHERE id=$1 AND project_id=$2`,[taskId,valid]); if (!current.rows[0]) throw new ProjectError("Task not found.",404);
  const t=current.rows[0];
  if (assignedOnly && (t.assignee_id!==actor || Object.keys(input).some(k=>!(["status"].includes(k))))) throw new ProjectError("Only assigned task status can be changed.",403);
  const assignee=input.assigneeId!==undefined?input.assigneeId:input.assignee_id!==undefined?input.assignee_id:t.assignee_id;
  if (assignee && !(await pool.query(`SELECT 1 FROM project_member WHERE project_id=$1 AND user_id=$2`,[valid,assignee])).rowCount) throw new ProjectError("Assignee must be a project member.");
  const milestone=input.milestoneId!==undefined?input.milestoneId:input.milestone_id!==undefined?input.milestone_id:t.milestone_id;
  if (milestone && !(await pool.query(`SELECT 1 FROM project_milestone WHERE project_id=$1 AND id=$2`,[valid,milestone])).rowCount) throw new ProjectError("Milestone not found.");
  const status=choice(input.status,taskStatuses,t.status);
  const weight=input.weight===undefined?t.weight:Number(input.weight); if (!Number.isInteger(weight)||weight<1||weight>1000) throw new ProjectError("Weight must be 1 to 1000.");
  const due=input.dueAt!==undefined?input.dueAt||null:input.due_at!==undefined?input.due_at||null:t.due_at;
  if (due && Number.isNaN(Date.parse(String(due)))) throw new ProjectError("Invalid task due date.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`UPDATE project_task SET title=$3,description=$4,assignee_id=$5,milestone_id=$6,status=$7,priority=$8,due_at=$9,weight=$10,completed_at=CASE WHEN $7='DONE' THEN COALESCE(completed_at,now()) ELSE NULL END,updated_at=now() WHERE id=$1 AND project_id=$2`,[taskId,valid,input.title===undefined?t.title:required(input.title,"Title"),input.description===undefined?t.description:optional(input.description,3000)??"",assignee,milestone,status,choice(input.priority,priorities,t.priority),due,weight]);
    await log(client,valid,actor,"task.updated",{id:taskId,status});
    if (assignee && assignee!==actor && assignee!==t.assignee_id) await client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href) VALUES($1,$2,'TASK_ASSIGNMENT',$3,$4)`,[assignee,valid,`Task assigned: ${t.title}`,`/admin/projects/${valid}?tab=tasks`]);
    await client.query("COMMIT");
  } catch(error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}
export async function deleteTask(id: string, taskId: string, actor: string) {
  const valid=projectId(id); if (!idPattern.test(taskId)) throw new ProjectError("Task not found.",404);
  const result=await pool.query(`DELETE FROM project_task WHERE id=$1 AND project_id=$2`,[taskId,valid]); if (!result.rowCount) throw new ProjectError("Task not found.",404);
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'task.deleted',$3)`,[valid,actor,JSON.stringify({id:taskId})]);
}
