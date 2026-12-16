import "server-only";
import { pool } from "@/lib/db";
import type { PoolClient } from "pg";
import { PROJECT_ICON_IDS } from "@/lib/project-icons";
import { parseHue } from "@/lib/folder-color";
import { MANAGER_ROLES } from "@/lib/roles";
import { addDemoLinks, parseTargets } from "@/lib/project-demos";
import { DELIVERY_STATUSES as statuses, nextStatuses, SERVICE_STATUSES, type DeliveryStatus } from "@/lib/project-lifecycle";

export class ProjectError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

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

export async function log(client: PoolClient, id: string | number, actor: string, action: string, metadata: Record<string,unknown> = {}) {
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
/** Names the project's manager and puts them on the team with edit rights. Only people whose role can manage projects qualify. */
async function assignManager(client: PoolClient, id: string | number, userId: string, actor: string) {
  const found = await client.query<{ role: string }>(`SELECT r.role FROM "user" u JOIN app_user_role r ON r.user_id=u.id AND r.disabled_at IS NULL WHERE u.id=$1`, [userId]);
  if (!found.rows[0]) throw new ProjectError("That person does not exist or has been disabled.", 404);
  if (!MANAGER_ROLES.includes(found.rows[0].role)) throw new ProjectError("The project manager must have the project manager or admin role.");
  await client.query(`INSERT INTO project_member(project_id,user_id,can_edit) VALUES($1,$2,true) ON CONFLICT(project_id,user_id) DO UPDATE SET can_edit=true`, [id, userId]);
  await client.query(`UPDATE project SET manager_id=$2 WHERE id=$1`, [id, userId]);
  await log(client, id, actor, "project.manager_assigned", { userId });
  if (userId !== actor) await notifyTeam(client, id, [userId], "You manage a new project");
}
/** Tells people they were put on a project. */
export async function notifyTeam(client: PoolClient, id: string | number, users: string[], lead: string) {
  if (users.length) await client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href)
    SELECT t.u,p.id,'PROJECT_ASSIGNMENT',$3||': '||p.title,'/admin/projects/'||p.id FROM project p, unnest($2::text[]) AS t(u) WHERE p.id=$1`, [id, users, lead]);
}
/** Locks the (not archived) project row for the rest of the transaction, so concurrent writes to it queue up. */
export async function lockProject(client: PoolClient, id: string) {
  const found = await client.query(`SELECT id FROM project WHERE id=$1 AND archived=false FOR UPDATE`, [id]);
  if (!found.rowCount) throw new ProjectError("Project not found.", 404);
}

/** A new project's fields, checked. No database access, so bad input fails before a transaction starts. */
export function parseNewProject(input: Record<string,unknown>) {
  const title = required(input.title,"Title");
  const clientName = required(input.clientName ?? input.client_name,"Client");
  const slug = required(input.slug ?? title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""),"Project code",80).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new ProjectError("Project code must use letters, numbers and hyphens.");
  const start = date(input.startDate ?? input.start_date), due = date(input.dueDate ?? input.due_date);
  if (start && due && due < start) throw new ProjectError("Due date must follow start date.");
  const team = userIds(input.memberIds ?? input.member_ids);
  const manager = optional(input.managerId ?? input.manager_id, 255);
  return { title, clientName, slug, start, due, team, manager, folder: input.folderId ?? input.folder_id,
    description: optional(input.description,5000) ?? "", status: choice(input.status,statuses,"PLANNED"), priority: choice(input.priority,priorities,"NORMAL"),
    staging: url(input.stagingUrl ?? input.staging_url), production: url(input.productionUrl ?? input.production_url), icon: choice(input.icon,PROJECT_ICON_IDS,"folder") };
}
export type NewProject = ReturnType<typeof parseNewProject>;

/**
 * Writes a new project with its team, manager and first activity, inside the caller's transaction: the one way a
 * project comes into being, used by the New project form and by demo conversion (lib/demo-conversion.ts).
 */
export async function insertProject(client: PoolClient, p: NewProject, actor: string) {
      const folder = await folderIdIn(client, p.folder);
      const created = await client.query<{id:string}>(`INSERT INTO project(slug,title,client_name,description,status,priority,start_date,due_date,staging_url,production_url,created_by,icon,folder_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [p.slug,p.title,p.clientName,p.description,p.status,p.priority,p.start,p.due,p.staging,p.production,actor,p.icon,folder]);
      const id=created.rows[0].id;
      await client.query(`INSERT INTO project_financial_summary(project_id,currency) VALUES($1,'EGP') ON CONFLICT DO NOTHING`, [id]);
      const team = [...new Set([...p.team,actor])];
      await members(client,id,team);
      // the creator edits only when their role can edit projects (a salesperson who converts a demo just follows it)
      await client.query(`UPDATE project_member SET can_edit=true WHERE project_id=$1 AND user_id=$2 AND EXISTS (SELECT 1 FROM app_user_role r WHERE r.user_id=$2 AND r.role=ANY($3::text[]))`,[id,actor,MANAGER_ROLES]);
      await log(client,id,actor,"project.created");
      if (folder) await log(client,id,actor,"project.folder_assigned",{folderId:folder});
      if (p.manager) await assignManager(client,id,p.manager,actor);
      await notifyTeam(client,id,team.filter((u)=>u!==actor&&u!==p.manager),"You were added to a project");
      return id;
}

export async function createProject(input: Record<string,unknown>, actor: string) {
  const project = parseNewProject(input);
  const demos = parseTargets(input.demoLinks);
  try {
    return await transaction(async (client) => {
      const id = await insertProject(client, project, actor);
      await addDemoLinks(client,id,demos,actor);
      return Number(id);
    });
  } catch(error) { if ((error as {code?:string}).code==="23505") throw new ProjectError("A project with that code already exists.",409); throw error; }
}

type ProjectRow = { title: string; client_name: string; description: string; status: string; priority: string; start_date: string | null; due_date: string | null; staging_url: string | null; production_url: string | null; icon: string | null; folder_id: string | null; service_status: string; manager_id: string | null };
const projectFieldNames: Record<string, string> = { client_name: "clientName", start_date: "startDate", due_date: "dueDate", staging_url: "stagingUrl", production_url: "productionUrl", folder_id: "folderId", service_status: "serviceStatus" };

/**
 * Saves the fields that were sent. A delivery status change must be a move lib/project-lifecycle.ts allows, and gets its
 * own activity entry; `expectedStatus` (the status on the person's screen) turns a change made meanwhile into a 409.
 * `admin`: the actor is an owner or admin. `undo`: taking back an approved suggestion, which may step back anywhere.
 */
export async function updateProject(id: string, input: Record<string,unknown>, actor: string, opts: { admin?: boolean; undo?: boolean } = {}) {
  const valid=projectId(id);
  await transaction(async (client) => {
    // the row is locked until commit: two people saving at once queue up, and each only writes the fields it sent
    const found=await client.query<ProjectRow>(`SELECT title,client_name,description,status,priority,start_date::text AS start_date,due_date::text AS due_date,staging_url,production_url,icon,folder_id::text AS folder_id,service_status,manager_id FROM project WHERE id=$1 AND archived=false FOR UPDATE`,[valid]);
    const p=found.rows[0]; if (!p) throw new ProjectError("Project not found.",404);
    const current: Record<string, unknown> = p;
    const next: Record<string, unknown> = {};
    const set = (column: string, value: unknown) => { if (value !== current[column]) next[column] = value; };
    if (input.title!==undefined) set("title",required(input.title,"Title"));
    const clientInput=pick(input,"clientName","client_name"); if (clientInput!==undefined) set("client_name",required(clientInput,"Client"));
    if (input.description!==undefined) set("description",optional(input.description,5000)??"");
    const status=choice(input.status,statuses,p.status as DeliveryStatus);
    if (input.expectedStatus!==undefined && input.expectedStatus!==p.status) throw new ProjectError("Someone else changed the status. Reload and try again.",409);
    if (status!==p.status && !opts.undo && !nextStatuses(p.status,opts.admin===true).includes(status)) {
      if (p.status==="CANCELLED" && !opts.admin) throw new ProjectError("Only an admin can reopen a cancelled project.",403);
      throw new ProjectError(`A project can't go from ${p.status.replace("_"," ").toLowerCase()} to ${status.replace("_"," ").toLowerCase()}.`,409);
    }
    set("status",status); set("service_status",choice(pick(input,"serviceStatus","service_status"),SERVICE_STATUSES,p.service_status as (typeof SERVICE_STATUSES)[number]));
    set("priority",choice(input.priority,priorities,p.priority));
    const startInput=pick(input,"startDate","start_date"), dueInput=pick(input,"dueDate","due_date");
    const start=startInput===undefined?p.start_date:date(startInput), due=dueInput===undefined?p.due_date:date(dueInput);
    if (start && due && due < start) throw new ProjectError("Due date must follow start date.");
    set("start_date",start); set("due_date",due);
    const staging=pick(input,"stagingUrl","staging_url"); if (staging!==undefined) set("staging_url",url(staging));
    const production=pick(input,"productionUrl","production_url"); if (production!==undefined) set("production_url",url(production));
    set("icon",choice(input.icon,PROJECT_ICON_IDS,p.icon || "folder"));
    const folderInput=pick(input,"folderId","folder_id"); if (folderInput!==undefined) set("folder_id",await folderIdIn(client,folderInput));
    const columns=Object.keys(next);
    // status and service have their own activity entries, so they are not repeated in "project.updated"
    const fields=columns.filter((c)=>c!=="status"&&c!=="service_status").map((c)=>projectFieldNames[c]??c);
    const values: unknown[]=[valid]; let statusParam=0; const sets=columns.map((column)=>{ values.push(next[column]); if (column==="status") statusParam=values.length; return `${column}=$${values.length}`; });
    if (statusParam) sets.push(`completed_at=CASE WHEN $${statusParam}='COMPLETED' THEN COALESCE(completed_at,now()) ELSE NULL END`);
    let onTeam=p.manager_id; // the manager, unless the new team list leaves them out
    const memberInput=pick(input,"memberIds","member_ids");
    if (memberInput!==undefined) {
      const wanted=userIds(memberInput);
      const before=(await client.query<{user_id:string}>(`SELECT user_id FROM project_member WHERE project_id=$1`,[valid])).rows.map((r)=>r.user_id);
      if (!sameSet(before,wanted)) {
        await members(client,valid,wanted); fields.push("members");
        if (onTeam && !wanted.includes(onTeam)) onTeam=null;
      }
    }
    const managerInput=pick(input,"managerId","manager_id");
    const manager=managerInput===undefined?onTeam:optional(managerInput,255);
    if (!fields.length && !columns.length && manager===p.manager_id && manager===onTeam) return;
    await client.query(`UPDATE project SET ${[...sets,"updated_at=now()"].join(",")} WHERE id=$1`,values);
    if (fields.length) await log(client,valid,actor,"project.updated",{ fields });
    if (next.status) await log(client,valid,actor,status==="COMPLETED"?"project.completed":"project.status_changed",{ from: p.status, to: status });
    if (next.service_status) await log(client,valid,actor,"project.service_changed",{ from: p.service_status, to: next.service_status });
    if (manager && (manager!==p.manager_id || manager!==onTeam)) await assignManager(client,valid,manager,actor);
    else if (!manager && p.manager_id) {
      await client.query(`UPDATE project SET manager_id=NULL WHERE id=$1`,[valid]);
      await log(client,valid,actor,"project.manager_removed",{ userId: p.manager_id });
    }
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
    if (!existing.rowCount && userId!==actor) await notifyTeam(client,valid,[userId],"You were added to a project");
    // saving the same access again is not news
    const was=existing.rows[0];
    if (!was || was.can_edit!==canEdit || was.can_view_finance!==canViewFinance) await log(client,valid,actor,"member.assigned",{userId,canEdit,canViewFinance});
    // a manager can edit the project: without that right, or a role that can have it, they are no longer its manager
    if (!MANAGER_ROLES.includes(found.rows[0].role) || (grantable && !canEdit)) await client.query(`UPDATE project SET manager_id=NULL WHERE id=$1 AND manager_id=$2`,[valid,userId]);
  });
}
export async function removeProjectMember(id: string, userId: string, actor: string) {
  const valid=projectId(id);
  await transaction(async (client) => {
    await lockProject(client,valid);
    const result=await client.query(`DELETE FROM project_member WHERE project_id=$1 AND user_id=$2`,[valid,userId]);
    if (!result.rowCount) throw new ProjectError("Member not found.",404);
    await client.query(`UPDATE project SET manager_id=NULL WHERE id=$1 AND manager_id=$2`,[valid,userId]);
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
function parseMilestone(input: Record<string,unknown>) {
  return { title:required(input.title,"Title"), description:optional(input.description,2000)??"", due:date(pick(input,"dueDate","due_date")) };
}
/** One new milestone, last in the list, inside the caller's transaction (the project must already be locked). */
export async function insertMilestone(client: PoolClient, id: string, input: Record<string,unknown>) {
  const m=parseMilestone(input);
  const result=await client.query<{id:string}>(`INSERT INTO project_milestone(project_id,title,description,due_date,position) VALUES($1,$2,$3,$4,COALESCE((SELECT max(position)+1 FROM project_milestone WHERE project_id=$1),0)) RETURNING id`,[id,m.title,m.description,m.due]);
  return { id:String(result.rows[0].id), title:m.title };
}
export async function addMilestone(id: string, input: Record<string,unknown>, actor: string) {
  const valid=projectId(id); parseMilestone(input);
  return transaction(async (client) => {
    await lockProject(client,valid);
    const m=await insertMilestone(client,valid,input);
    await log(client,valid,actor,"milestone.created",m);
    return Number(m.id);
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

function parseTask(input: Record<string,unknown>) {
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
export async function addTask(id: string, input: Record<string,unknown>, actor: string) {
  const valid=projectId(id); parseTask(input);
  return transaction(async (client) => {
    await lockProject(client,valid);
    const t=await insertTask(client,valid,input);
    await log(client,valid,actor,"task.created",{id:t.id,title:t.title});
    if (t.assignee && t.assignee!==actor) await notifyAssignee(client,t.assignee,valid,t.title);
    return Number(t.id);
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
