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
// Reads (listProjects, getProject) live in lib/admin-data.ts on Prisma; this file keeps the transactional writes.

async function log(client: PoolClient, id: string | number, actor: string, action: string, metadata: Record<string,unknown> = {}) {
  await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,$3,$4)`, [id,actor,action,JSON.stringify(metadata)]);
}
/** Runs `work` in one transaction on its own connection; any error rolls everything back. */
async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}
/** The value for `a` (camelCase) or `b` (snake_case) in the input; undefined when neither was sent (null and "" count as sent). */
const pick = (input: Record<string, unknown>, a: string, b: string) => input[a] !== undefined ? input[a] : input[b];
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

async function members(client: PoolClient, id: string | number, ids: string[]) {
  if (ids.length) {
    const found = await client.query<{id:string}>(`SELECT u.id FROM "user" u JOIN app_user_role r ON r.user_id=u.id AND r.disabled_at IS NULL WHERE u.id=ANY($1::text[])`, [ids]);
    if (found.rowCount !== ids.length) throw new ProjectError("Some of the chosen people do not exist or have been disabled.");
  }
  await client.query(`DELETE FROM project_member WHERE project_id=$1 AND NOT (user_id=ANY($2::text[]))`, [id,ids]);
  for (const userId of ids) await client.query(`INSERT INTO project_member(project_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [id,userId]);
}
async function folderIdIn(client: PoolClient, value: unknown) {
  if (value == null || value === "") return null;
  const id = String(value);
  if (!idPattern.test(id) || !(await client.query(`SELECT 1 FROM project_folder WHERE id=$1`, [id])).rowCount) throw new ProjectError("Folder not found.", 404);
  return id;
}
/** Locks the (not archived) project row for the rest of the transaction, so concurrent writes to it queue up. */
async function lockProject(client: PoolClient, id: string) {
  const found = await client.query(`SELECT id FROM project WHERE id=$1 AND archived=false FOR UPDATE`, [id]);
  if (!found.rowCount) throw new ProjectError("Project not found.", 404);
}

export async function createProject(input: Record<string,unknown>, actor: string) {
  const title = required(input.title,"Title");
  const clientName = required(input.clientName ?? input.client_name,"Client");
  const slug = required(input.slug ?? title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""),"Project code",80).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new ProjectError("Project code must use letters, numbers and hyphens.");
  const start = date(input.startDate ?? input.start_date), due = date(input.dueDate ?? input.due_date);
  if (start && due && due < start) throw new ProjectError("Due date must follow start date.");
  const team = userIds(input.memberIds ?? input.member_ids);
  const demos = parseTargets(input.demoLinks);
  try {
    return await transaction(async (client) => {
      const folder = await folderIdIn(client, input.folderId ?? input.folder_id);
      const created = await client.query<{id:string}>(`INSERT INTO project(slug,title,client_name,description,status,priority,start_date,due_date,staging_url,production_url,created_by,icon,folder_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [slug,title,clientName,optional(input.description,5000) ?? "",choice(input.status,statuses,"PLANNED"),choice(input.priority,priorities,"NORMAL"),start,due,url(input.stagingUrl ?? input.staging_url),url(input.productionUrl ?? input.production_url),actor,choice(input.icon,PROJECT_ICON_IDS,"folder"),folder]);
      const id=created.rows[0].id;
      await client.query(`INSERT INTO project_financial_summary(project_id,currency) VALUES($1,'EGP') ON CONFLICT DO NOTHING`, [id]);
      await members(client,id,[...new Set([...team,actor])]);
      await client.query(`UPDATE project_member SET can_edit=true WHERE project_id=$1 AND user_id=$2`,[id,actor]);
      await log(client,id,actor,"project.created");
      await addDemoLinks(client,id,demos,actor);
      return Number(id);
    });
  } catch(error) { if ((error as {code?:string}).code==="23505") throw new ProjectError("A project with that code already exists.",409); throw error; }
}

type ProjectRow = { title: string; client_name: string; description: string; status: string; priority: string; start_date: string | null; due_date: string | null; staging_url: string | null; production_url: string | null; icon: string | null; folder_id: string | null };
const projectFieldNames: Record<string, string> = { client_name: "clientName", start_date: "startDate", due_date: "dueDate", staging_url: "stagingUrl", production_url: "productionUrl", folder_id: "folderId" };

export async function updateProject(id: string, input: Record<string,unknown>, actor: string) {
  const valid=projectId(id);
  await transaction(async (client) => {
    // the row is locked until commit: two people saving at once queue up, and each only writes the fields it sent
    const found=await client.query<ProjectRow>(`SELECT title,client_name,description,status,priority,start_date::text AS start_date,due_date::text AS due_date,staging_url,production_url,icon,folder_id::text AS folder_id FROM project WHERE id=$1 AND archived=false FOR UPDATE`,[valid]);
    const p=found.rows[0]; if (!p) throw new ProjectError("Project not found.",404);
    const current: Record<string, unknown> = p;
    const next: Record<string, unknown> = {};
    const set = (column: string, value: unknown) => { if (value !== current[column]) next[column] = value; };
    if (input.title!==undefined) set("title",required(input.title,"Title"));
    const clientInput=pick(input,"clientName","client_name"); if (clientInput!==undefined) set("client_name",required(clientInput,"Client"));
    if (input.description!==undefined) set("description",optional(input.description,5000)??"");
    set("status",choice(input.status,statuses,p.status)); set("priority",choice(input.priority,priorities,p.priority));
    const startInput=pick(input,"startDate","start_date"), dueInput=pick(input,"dueDate","due_date");
    const start=startInput===undefined?p.start_date:date(startInput), due=dueInput===undefined?p.due_date:date(dueInput);
    if (start && due && due < start) throw new ProjectError("Due date must follow start date.");
    set("start_date",start); set("due_date",due);
    const staging=pick(input,"stagingUrl","staging_url"); if (staging!==undefined) set("staging_url",url(staging));
    const production=pick(input,"productionUrl","production_url"); if (production!==undefined) set("production_url",url(production));
    set("icon",choice(input.icon,PROJECT_ICON_IDS,p.icon || "folder"));
    const folderInput=pick(input,"folderId","folder_id"); if (folderInput!==undefined) set("folder_id",await folderIdIn(client,folderInput));
    const columns=Object.keys(next);
    const fields=columns.map((c)=>projectFieldNames[c]??c);
    const values: unknown[]=[valid]; let statusParam=0; const sets=columns.map((column)=>{ values.push(next[column]); if (column==="status") statusParam=values.length; return `${column}=$${values.length}`; });
    if (statusParam) sets.push(`completed_at=CASE WHEN $${statusParam}='COMPLETED' THEN COALESCE(completed_at,now()) ELSE NULL END`);
    const memberInput=pick(input,"memberIds","member_ids");
    if (memberInput!==undefined) {
      const wanted=userIds(memberInput);
      const before=(await client.query<{user_id:string}>(`SELECT user_id FROM project_member WHERE project_id=$1`,[valid])).rows.map((r)=>r.user_id);
      if (!sameSet(before,wanted)) { await members(client,valid,wanted); fields.push("members"); }
    }
    if (!fields.length) return;
    await client.query(`UPDATE project SET ${[...sets,"updated_at=now()"].join(",")} WHERE id=$1`,values);
    await log(client,valid,actor,"project.updated",{ fields });
  });
}

export async function archiveProject(id: string, actor: string) {
  const valid=projectId(id);
  await transaction(async (client) => {
    const result=await client.query(`UPDATE project SET archived=true,updated_at=now() WHERE id=$1 AND archived=false`,[valid]);
    if (!result.rowCount) throw new ProjectError("Project not found.",404);
    await log(client,valid,actor,"project.archived");
  });
}
/** Archived projects, the most recently archived first. The caller has checked for an admin. */
export async function listArchivedProjects() {
  const { rows } = await pool.query<{id:string;title:string;client_name:string;archived_at:Date}>(`SELECT p.id,p.title,p.client_name,
    COALESCE((SELECT max(a.created_at) FROM project_activity a WHERE a.project_id=p.id AND a.action='project.archived'),p.updated_at) AS archived_at
    FROM project p WHERE p.archived ORDER BY archived_at DESC,p.id DESC LIMIT 200`);
  return rows.map((r) => ({ id: Number(r.id), title: r.title, client_name: r.client_name, archived_at: new Date(r.archived_at).toISOString() }));
}
/** Undoes an archive: the project is back in every list with its tasks, files, team and client access as they were. */
export async function restoreProject(id: string, actor: string) {
  const valid=projectId(id);
  await transaction(async (client) => {
    const result=await client.query(`UPDATE project SET archived=false,updated_at=now() WHERE id=$1 AND archived=true`,[valid]);
    if (!result.rowCount) throw new ProjectError("No archived project with that ID.",404);
    await log(client,valid,actor,"project.restored");
  });
}

export async function setProjectMember(id: string, input: Record<string,unknown>, actor: string, actorRole: string) {
  const valid=projectId(id), userId=required(input.userId,"Member ID",255);
  const requestedEdit=input.canEdit===true;
  const requestedFinance=input.canViewFinance===true;
  if (input.canViewFinance!==undefined && !["OWNER","ADMIN"].includes(actorRole)) throw new ProjectError("Only admins can change financial access.",403);
  await transaction(async (client) => {
    await lockProject(client,valid);
    const found=await client.query<{role:string}>(`SELECT r.role FROM "user" u JOIN app_user_role r ON r.user_id=u.id AND r.disabled_at IS NULL WHERE u.id=$1`,[userId]);
    if (!found.rowCount) throw new ProjectError("That person does not exist or has been disabled.",404);
    // the edit and finance grants only mean something for project managers: owners and admins have full access by role,
    // finance staff see finance by role, and members never edit; for them the grants are stored as false, never refused
    const grantable=found.rows[0].role==="PROJECT_MANAGER";
    const existing=await client.query<{can_view_finance:boolean;can_edit:boolean}>(`SELECT can_view_finance,can_edit FROM project_member WHERE project_id=$1 AND user_id=$2`,[valid,userId]);
    const canEdit=grantable && (input.canEdit===undefined ? (existing.rows[0]?.can_edit ?? false) : requestedEdit);
    const canViewFinance=grantable && (input.canViewFinance===undefined ? (existing.rows[0]?.can_view_finance ?? false) : requestedFinance);
    await client.query(`INSERT INTO project_member(project_id,user_id,can_edit,can_view_finance) VALUES($1,$2,$3,$4)
      ON CONFLICT(project_id,user_id) DO UPDATE SET can_edit=excluded.can_edit,can_view_finance=excluded.can_view_finance`,[valid,userId,canEdit,canViewFinance]);
    await log(client,valid,actor,"member.assigned",{userId,canEdit,canViewFinance});
  });
}
export async function removeProjectMember(id: string, userId: string, actor: string) {
  const valid=projectId(id);
  await transaction(async (client) => {
    await lockProject(client,valid);
    const result=await client.query(`DELETE FROM project_member WHERE project_id=$1 AND user_id=$2`,[valid,userId]);
    if (!result.rowCount) throw new ProjectError("Member not found.",404);
    await log(client,valid,actor,"member.removed",{userId});
  });
}

/** Files one project under a folder (null = unfiled). The caller has checked project edit rights. */
export async function moveProjectToFolder(id: string, folder: unknown, actor: string) {
  const valid = projectId(id);
  await transaction(async (client) => {
    const target = await folderIdIn(client, folder);
    const result = await client.query(`UPDATE project SET folder_id=$2,updated_at=now() WHERE id=$1 AND archived=false`, [valid, target]);
    if (!result.rowCount) throw new ProjectError("Project not found.", 404);
    await log(client, valid, actor, "project.moved", { folderId: target });
  });
}

/* ───────────── milestones ───────────── */

function milestoneKey(value: string) { if (!idPattern.test(value)) throw new ProjectError("Milestone not found.",404); return value; }
/** The milestone row, locked; 404 when it is missing or its project is archived. */
async function lockMilestone(client: PoolClient, id: string, milestone: string) {
  const found=await client.query<{title:string;description:string;due_date:string|null}>(`SELECT m.title,m.description,m.due_date::text AS due_date FROM project_milestone m JOIN project p ON p.id=m.project_id AND p.archived=false WHERE m.id=$1 AND m.project_id=$2 FOR UPDATE OF m`,[milestone,id]);
  if (!found.rows[0]) throw new ProjectError("Milestone not found.",404);
  return found.rows[0];
}
export async function addMilestone(id: string, input: Record<string,unknown>, actor: string) {
  const valid=projectId(id), title=required(input.title,"Title"), description=optional(input.description,2000)??"", due=date(pick(input,"dueDate","due_date"));
  return transaction(async (client) => {
    await lockProject(client,valid);
    const result=await client.query<{id:string}>(`INSERT INTO project_milestone(project_id,title,description,due_date,position) VALUES($1,$2,$3,$4,COALESCE((SELECT max(position)+1 FROM project_milestone WHERE project_id=$1),0)) RETURNING id`,[valid,title,description,due]);
    await log(client,valid,actor,"milestone.created",{id:result.rows[0].id,title});
    return Number(result.rows[0].id);
  });
}
export async function updateMilestone(id: string, milestone: string, input: Record<string,unknown>, actor: string) {
  const valid=projectId(id), mid=milestoneKey(milestone);
  await transaction(async (client) => {
    const m=await lockMilestone(client,valid,mid);
    const title=input.title===undefined?m.title:required(input.title,"Title");
    const description=input.description===undefined?m.description:optional(input.description,2000)??"";
    const dueInput=pick(input,"dueDate","due_date"); const due=dueInput===undefined?m.due_date:date(dueInput);
    const fields=[title!==m.title&&"title",description!==m.description&&"description",due!==m.due_date&&"dueDate"].filter(Boolean);
    if (!fields.length) return;
    await client.query(`UPDATE project_milestone SET title=$3,description=$4,due_date=$5,updated_at=now() WHERE id=$1 AND project_id=$2`,[mid,valid,title,description,due]);
    await log(client,valid,actor,"milestone.updated",{id:mid,title,fields});
  });
}
/** Deletes the milestone; its tasks stay, without a milestone. */
export async function deleteMilestone(id: string, milestone: string, actor: string) {
  const valid=projectId(id), mid=milestoneKey(milestone);
  await transaction(async (client) => {
    const m=await lockMilestone(client,valid,mid);
    await client.query(`UPDATE project_task SET milestone_id=NULL WHERE milestone_id=$1 AND project_id=$2`,[mid,valid]);
    await client.query(`DELETE FROM project_milestone WHERE id=$1 AND project_id=$2`,[mid,valid]);
    await log(client,valid,actor,"milestone.deleted",{id:mid,title:m.title});
  });
}

/* ───────────── tasks ───────────── */

function taskKey(value: string) { if (!idPattern.test(value)) throw new ProjectError("Task not found.",404); return value; }
function taskWeight(value: unknown) {
  const weight = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isInteger(weight)||weight<1||weight>1000) throw new ProjectError("Weight must be a whole number from 1 to 1000.");
  return weight;
}
/** A task's due date: "" / null clears it; YYYY-MM-DD is stored as that day at UTC midnight, so it never shifts a day; or an ISO timestamp. */
function taskDue(value: unknown) {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new ProjectError("Invalid task due date.");
  if (datePattern.test(value)) return `${date(value)}T00:00:00.000Z`;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) throw new ProjectError("Invalid task due date.");
  return new Date(parsed).toISOString();
}
async function assigneeOk(client: PoolClient, id: string, assignee: unknown) {
  if (typeof assignee!=="string" || !(await client.query(`SELECT 1 FROM project_member WHERE project_id=$1 AND user_id=$2`,[id,assignee])).rowCount) throw new ProjectError("Assignee must be a project member.");
}
async function milestoneOk(client: PoolClient, id: string, milestone: unknown) {
  if (!idPattern.test(String(milestone)) || !(await client.query(`SELECT 1 FROM project_milestone WHERE project_id=$1 AND id=$2`,[id,milestone])).rowCount) throw new ProjectError("Milestone not found.");
}
const notifyAssignee = (client: PoolClient, assignee: string, id: string, title: string) =>
  client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href) VALUES($1,$2,'TASK_ASSIGNMENT',$3,$4)`,[assignee,id,`Task assigned: ${title}`,`/admin/projects/${id}?tab=tasks`]);

export async function addTask(id: string, input: Record<string,unknown>, actor: string) {
  const valid=projectId(id), title=required(input.title,"Title");
  const assignee=pick(input,"assigneeId","assignee_id")||null, milestone=pick(input,"milestoneId","milestone_id")||null;
  const weight=input.weight===undefined?1:taskWeight(input.weight);
  const due=taskDue(pick(input,"dueAt","due_at"));
  const status=choice(input.status,taskStatuses,"TODO"), priority=choice(input.priority,priorities,"NORMAL"), description=optional(input.description,3000)??"";
  return transaction(async (client) => {
    await lockProject(client,valid);
    if (assignee) await assigneeOk(client,valid,assignee);
    if (milestone) await milestoneOk(client,valid,milestone);
    const result=await client.query<{id:string}>(`INSERT INTO project_task(project_id,milestone_id,title,description,assignee_id,status,priority,due_at,weight,completed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $6='DONE' THEN now() ELSE NULL END) RETURNING id`,[valid,milestone,title,description,assignee,status,priority,due,weight]);
    await log(client,valid,actor,"task.created",{id:result.rows[0].id,title});
    if (typeof assignee==="string" && assignee!==actor) await notifyAssignee(client,assignee,valid,title);
    return Number(result.rows[0].id);
  });
}
export async function updateTask(id: string, task: string, input: Record<string,unknown>, actor: string, assignedOnly = false) {
  const valid=projectId(id), tid=taskKey(task);
  await transaction(async (client) => {
    // the task row is locked until commit, and only the fields that were sent (and really differ) are written
    const found=await client.query(`SELECT t.* FROM project_task t JOIN project p ON p.id=t.project_id AND p.archived=false WHERE t.id=$1 AND t.project_id=$2 FOR UPDATE OF t`,[tid,valid]);
    const t=found.rows[0]; if (!t) throw new ProjectError("Task not found.",404);
    if (assignedOnly && (t.assignee_id!==actor || Object.keys(input).some(k=>k!=="status"))) throw new ProjectError("Only assigned task status can be changed.",403);
    const next: Record<string, unknown> = {}; const fields: string[] = [];
    const set = (field: string, column: string, value: unknown, current: unknown) => { if (value !== current) { next[column] = value; fields.push(field); } };
    if (input.title!==undefined) set("title","title",required(input.title,"Title"),t.title);
    if (input.description!==undefined) set("description","description",optional(input.description,3000)??"",t.description);
    const assigneeInput=pick(input,"assigneeId","assignee_id");
    if (assigneeInput!==undefined) {
      const assignee=assigneeInput||null;
      // checked only when it changes: a member who was removed from the project can still hold their old tasks
      if (assignee!==t.assignee_id && assignee) await assigneeOk(client,valid,assignee);
      set("assigneeId","assignee_id",assignee,t.assignee_id);
    }
    const milestoneInput=pick(input,"milestoneId","milestone_id");
    if (milestoneInput!==undefined) {
      const milestone=milestoneInput?String(milestoneInput):null, before=t.milestone_id==null?null:String(t.milestone_id);
      if (milestone!==null && milestone!==before) await milestoneOk(client,valid,milestone);
      set("milestoneId","milestone_id",milestone,before);
    }
    set("status","status",choice(input.status,taskStatuses,t.status),t.status);
    set("priority","priority",choice(input.priority,priorities,t.priority),t.priority);
    if (input.weight!==undefined) set("weight","weight",taskWeight(input.weight),t.weight);
    const dueInput=pick(input,"dueAt","due_at");
    if (dueInput!==undefined) set("dueAt","due_at",taskDue(dueInput),t.due_at ? new Date(t.due_at).toISOString() : null);
    if (!fields.length) return;
    const values: unknown[]=[tid,valid]; let statusParam=0; const sets=Object.keys(next).map((column)=>{ values.push(next[column]); if (column==="status") statusParam=values.length; return `${column}=$${values.length}`; });
    if (statusParam) sets.push(`completed_at=CASE WHEN $${statusParam}='DONE' THEN COALESCE(completed_at,now()) ELSE NULL END`);
    await client.query(`UPDATE project_task SET ${[...sets,"updated_at=now()"].join(",")} WHERE id=$1 AND project_id=$2`,values);
    const title=(next.title as string|undefined)??t.title;
    await log(client,valid,actor,"task.updated",{id:tid,title,status:(next.status as string|undefined)??t.status,fields});
    const assignee=next.assignee_id as string|null|undefined;
    if (assignee && assignee!==actor) await notifyAssignee(client,assignee,valid,title);
  });
}
export async function deleteTask(id: string, task: string, actor: string) {
  const valid=projectId(id), tid=taskKey(task);
  await transaction(async (client) => {
    const result=await client.query<{title:string}>(`DELETE FROM project_task t USING project p WHERE t.id=$1 AND t.project_id=$2 AND p.id=t.project_id AND p.archived=false RETURNING t.title`,[tid,valid]);
    if (!result.rows[0]) throw new ProjectError("Task not found.",404);
    await log(client,valid,actor,"task.deleted",{id:tid,title:result.rows[0].title});
  });
}
