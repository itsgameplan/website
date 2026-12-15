import "server-only";
import { pool } from "@/lib/db";
import type { PoolClient } from "pg";
import { PROJECT_ICON_IDS } from "@/lib/project-icons";
import { parseHue } from "@/lib/folder-color";
import { addDemoLinks, parseTargets } from "@/lib/project-demos";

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
/** "" / null = no folder; otherwise the folder must exist. */
async function folderId(value: unknown) {
  if (value == null || value === "") return null;
  const id = String(value);
  if (!idPattern.test(id) || !(await pool.query(`SELECT 1 FROM project_folder WHERE id=$1`, [id])).rowCount) throw new ProjectError("Folder not found.", 404);
  return id;
}

/* ───────────── folders (groups of projects on the Projects page) ───────────── */

function folderName(value: unknown) { return required(value, "Folder name", 80).replace(/\s+/g, " "); }
const duplicateFolder = (error: unknown) => (error as { code?: string }).code === "23505";

export async function createFolder(input: Record<string, unknown>, actor: string) {
  const name = folderName(input.name);
  try {
    const { rows } = await pool.query<{ id: string }>(`INSERT INTO project_folder(name,created_by) VALUES($1,$2) RETURNING id`, [name, actor]);
    return { id: Number(rows[0].id), name };
  } catch (error) { if (duplicateFolder(error)) throw new ProjectError("A folder with that name already exists.", 409); throw error; }
}
/** Changes a folder's name and/or colour ({name?, hue?}; hue null = back to the automatic colour). */
export async function renameFolder(id: string, input: Record<string, unknown>) {
  if (!idPattern.test(id)) throw new ProjectError("Folder not found.", 404);
  const values: unknown[] = [id], sets: string[] = [];
  const name = input.name === undefined ? undefined : folderName(input.name);
  if (name !== undefined) { values.push(name); sets.push(`name=$${values.length}`); }
  if (input.hue !== undefined) {
    try { values.push(parseHue(input.hue)); } catch (error) { throw new ProjectError((error as Error).message, 400); }
    sets.push(`hue=$${values.length}`);
  }
  if (!sets.length) throw new ProjectError("Nothing to change.", 400);
  try {
    const result = await pool.query(`UPDATE project_folder SET ${sets.join(",")},updated_at=now() WHERE id=$1`, values);
    if (!result.rowCount) throw new ProjectError("Folder not found.", 404);
    return { id: Number(id), name };
  } catch (error) { if (duplicateFolder(error)) throw new ProjectError("A folder with that name already exists.", 409); throw error; }
}
/** Removes the folder only: its projects stay, unfiled (ON DELETE SET NULL). */
export async function deleteFolder(id: string) {
  if (!idPattern.test(id)) throw new ProjectError("Folder not found.", 404);
  const result = await pool.query(`DELETE FROM project_folder WHERE id=$1`, [id]);
  if (!result.rowCount) throw new ProjectError("Folder not found.", 404);
}
/** Files one project under a folder (null = unfiled). The caller has checked project edit rights. */
export async function moveProjectToFolder(id: string, folder: unknown, actor: string) {
  const valid = projectId(id), target = await folderId(folder);
  const result = await pool.query(`UPDATE project SET folder_id=$2,updated_at=now() WHERE id=$1 AND archived=false`, [valid, target]);
  if (!result.rowCount) throw new ProjectError("Project not found.", 404);
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'project.moved',$3)`, [valid, actor, JSON.stringify({ folderId: target })]);
}
// Reads (listProjects, getProject) live in lib/admin-data.ts on Prisma; this file keeps the transactional writes.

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
  const folder = await folderId(input.folderId ?? input.folder_id);
  const demos = parseTargets(input.demoLinks);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const created = await client.query<{id:string}>(`INSERT INTO project(slug,title,client_name,description,status,priority,start_date,due_date,staging_url,production_url,created_by,icon,folder_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [slug,title,clientName,optional(input.description,5000) ?? "",choice(input.status,statuses,"PLANNED"),choice(input.priority,priorities,"NORMAL"),start,due,url(input.stagingUrl ?? input.staging_url),url(input.productionUrl ?? input.production_url),actor,choice(input.icon,PROJECT_ICON_IDS,"folder"),folder]);
    const id=created.rows[0].id;
    await client.query(`INSERT INTO project_financial_summary(project_id,currency) VALUES($1,'EGP') ON CONFLICT DO NOTHING`, [id]);
    await members(client,id,[...new Set([...team,actor])]);
    await client.query(`UPDATE project_member SET can_edit=true WHERE project_id=$1 AND user_id=$2`,[id,actor]);
    await client.query(`INSERT INTO project_financial_summary(project_id,currency) VALUES($1,'EGP') ON CONFLICT DO NOTHING`,[id]);
    await log(client,id,actor,"project.created");
    await addDemoLinks(client,id,demos,actor);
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
  const folderInput=input.folderId !== undefined ? input.folderId : input.folder_id;
  const folder=folderInput === undefined ? p.folder_id : await folderId(folderInput);
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`UPDATE project SET title=$2,client_name=$3,description=$4,status=$5,priority=$6,start_date=$7,due_date=$8,staging_url=$9,production_url=$10,icon=$11,folder_id=$12,completed_at=CASE WHEN $5='COMPLETED' THEN COALESCE(completed_at,now()) ELSE NULL END,updated_at=now() WHERE id=$1`,[valid,input.title===undefined?p.title:required(input.title,"Title"),input.clientName===undefined&&input.client_name===undefined?p.client_name:required(input.clientName??input.client_name,"Client"),input.description===undefined?p.description:optional(input.description,5000)??"",choice(input.status,statuses,p.status),choice(input.priority,priorities,p.priority),start,due,input.stagingUrl===undefined&&input.staging_url===undefined?p.staging_url:url(input.stagingUrl??input.staging_url),input.productionUrl===undefined&&input.production_url===undefined?p.production_url:url(input.productionUrl??input.production_url),choice(input.icon,PROJECT_ICON_IDS,p.icon || "folder"),folder]);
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
    // the edit and finance grants only mean something for project managers: owners and admins have full access by role,
    // finance staff see finance by role, and members never edit; for them the grants are stored as false, never refused
    const grantable=found.rows[0].role==="PROJECT_MANAGER";
    const project=await client.query(`SELECT 1 FROM project WHERE id=$1 AND archived=false`,[valid]);
    if (!project.rowCount) throw new ProjectError("Project not found.",404);
    const existing=await client.query<{can_view_finance:boolean;can_edit:boolean}>(`SELECT can_view_finance,can_edit FROM project_member WHERE project_id=$1 AND user_id=$2`,[valid,userId]);
    const canEdit=grantable && (input.canEdit===undefined ? (existing.rows[0]?.can_edit ?? false) : requestedEdit);
    const canViewFinance=grantable && (input.canViewFinance===undefined ? (existing.rows[0]?.can_view_finance ?? false) : requestedFinance);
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
