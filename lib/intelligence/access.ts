import { pool } from "@/lib/db";
import type { AppRole, AppUser } from "@/lib/permissions";

/**
 * Authorization for Project Intelligence, expressed in the existing role model (lib/permissions.ts):
 *  - project visibility: OWNER/ADMIN see every project; others only projects they are members of;
 *  - project edits: OWNER/ADMIN, or a PROJECT_MANAGER member with can_edit;
 *  - finance: OWNER/ADMIN, FINANCE members, or a PROJECT_MANAGER member with can_view_finance;
 *  - mail: only the mailbox owner, plus project members for threads CONFIRMED + shared to their project.
 *    Admin rights never open someone's private (unshared) mail.
 * Every check reads the database at call time, so a removed membership or disabled role takes effect at once.
 */
export class AccessError extends Error {
  constructor(message: string, public status: 400 | 401 | 403 | 404 | 409 = 403) { super(message); }
}

const ID = /^[1-9]\d{0,18}$/;
export const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
const admin = (role: AppRole) => role === "OWNER" || role === "ADMIN";

/** The user's current, active role (never trust a role carried from an earlier request). */
export async function freshUser(userId: string): Promise<AppUser | null> {
  const { rows } = await pool.query<{ id: string; name: string; email: string; role: AppRole }>(
    `SELECT u.id, u.name, u.email, r.role FROM "user" u JOIN app_user_role r ON r.user_id=u.id AND r.disabled_at IS NULL WHERE u.id=$1`, [userId]);
  return rows[0] ?? null;
}

export type ProjectAccess = { view: boolean; edit: boolean; finance: boolean; member: boolean; admin: boolean };

export async function projectAccess(user: AppUser, projectId: string): Promise<ProjectAccess> {
  const none = { view: false, edit: false, finance: false, member: false, admin: false };
  if (!isId(projectId)) return none;
  const { rows } = await pool.query<{ archived: boolean; can_edit: boolean | null; can_view_finance: boolean | null; is_member: boolean }>(
    `SELECT p.archived, m.can_edit, m.can_view_finance, (m.user_id IS NOT NULL) AS is_member FROM project p LEFT JOIN project_member m ON m.project_id=p.id AND m.user_id=$2 WHERE p.id=$1`, [projectId, user.id]);
  const p = rows[0];
  if (!p || p.archived) return none;
  if (admin(user.role)) return { view: true, edit: true, finance: true, member: p.is_member, admin: true };
  if (!p.is_member) return none;
  return {
    view: true, member: true, admin: false,
    edit: user.role === "PROJECT_MANAGER" && Boolean(p.can_edit),
    finance: user.role === "FINANCE" || (user.role === "PROJECT_MANAGER" && Boolean(p.can_view_finance)),
  };
}

export async function requireProjectView(user: AppUser, projectId: string) {
  const a = await projectAccess(user, projectId);
  if (!a.view) throw new AccessError("Project not found.", 404);
  return a;
}

/** Project ids the user can see (null = all, for admins). */
export async function visibleProjectIds(user: AppUser): Promise<string[] | null> {
  if (admin(user.role)) return null;
  const { rows } = await pool.query<{ project_id: string }>(`SELECT m.project_id FROM project_member m JOIN project p ON p.id=m.project_id AND p.archived=false WHERE m.user_id=$1`, [user.id]);
  return rows.map((r) => String(r.project_id));
}

/** Projects where the user may see restricted financial intelligence. */
export async function financeProjectIds(user: AppUser): Promise<string[] | null> {
  if (admin(user.role)) return null;
  const { rows } = await pool.query<{ project_id: string }>(
    `SELECT m.project_id FROM project_member m JOIN project p ON p.id=m.project_id AND p.archived=false WHERE m.user_id=$1 AND ($2='FINANCE' OR ($2='PROJECT_MANAGER' AND m.can_view_finance))`, [user.id, user.role]);
  return rows.map((r) => String(r.project_id));
}

/** Owner of the mailbox, or a member of a project the thread is confirmed + shared with. */
export async function canViewThread(user: AppUser, threadId: string): Promise<{ owner: boolean; projectIds: string[] }> {
  if (!isId(threadId)) return { owner: false, projectIds: [] };
  const { rows } = await pool.query<{ owner_id: string }>(`SELECT c.user_id AS owner_id FROM email_thread t JOIN email_connection c ON c.id=t.connection_id WHERE t.id=$1`, [threadId]);
  if (!rows[0]) return { owner: false, projectIds: [] };
  const owner = rows[0].owner_id === user.id;
  const links = await pool.query<{ project_id: string }>(`SELECT project_id FROM project_email_link WHERE thread_id=$1 AND status='CONFIRMED' AND shared`, [threadId]);
  const projectIds: string[] = [];
  for (const l of links.rows) if ((await projectAccess(user, String(l.project_id))).view) projectIds.push(String(l.project_id));
  return { owner, projectIds };
}

export async function requireThreadView(user: AppUser, threadId: string) {
  const v = await canViewThread(user, threadId);
  if (!v.owner && !v.projectIds.length) throw new AccessError("Thread not found.", 404);
  return v;
}

export async function requireThreadOwner(user: AppUser, threadId: string) {
  const v = await canViewThread(user, threadId);
  if (!v.owner) throw new AccessError("Only the mailbox owner can change how this thread is shared.", v.projectIds.length ? 403 : 404);
}

type SuggestionForAccess = { project_id: string; type: string; supported: boolean; restricted_financial: boolean; contractual: boolean; target_type: string | null; target_id: string | null };

/** Can the user see this suggestion at all (restricted financial items need finance access). */
export async function canViewSuggestion(user: AppUser, s: SuggestionForAccess) {
  const a = await projectAccess(user, String(s.project_id));
  return a.view && (!s.restricted_financial || a.finance);
}

const NOTE_TYPES = ["ADD_PROJECT_NOTE", "RECORD_CLIENT_DECISION", "RECORD_APPROVAL", "ADD_PROJECT_RISK", "FLAG_SCOPE_CHANGE"];

/**
 * Users approve only what they could do by hand:
 *  - task/milestone/project changes → project edit rights (status-only changes also allowed for the task's assignee,
 *    exactly like PATCH /tasks/:id with assignedOnly);
 *  - notes → any member who can comment on the project;
 *  - financial or contractual items → finance access as well;
 *  - display-only items → anyone who can see them (acknowledging changes nothing).
 */
export async function canApprove(user: AppUser, s: SuggestionForAccess): Promise<{ ok: boolean; reason?: string; assignedOnly?: boolean }> {
  const a = await projectAccess(user, String(s.project_id));
  if (!a.view) return { ok: false, reason: "no access to this project" };
  if ((s.restricted_financial || s.contractual) && !a.finance) return { ok: false, reason: "financial or contractual items need finance access" };
  if (!s.supported) return { ok: true };
  if (NOTE_TYPES.includes(s.type) || (s.type === "ADD_BLOCKER" && s.target_type !== "task")) return { ok: true };
  if (a.edit) return { ok: true };
  if ((s.type === "CHANGE_TASK_STATUS" || s.type === "ADD_BLOCKER") && s.target_type === "task" && s.target_id) {
    const t = await pool.query<{ assignee_id: string | null }>(`SELECT assignee_id FROM project_task WHERE id=$1 AND project_id=$2`, [s.target_id, s.project_id]);
    if (t.rows[0]?.assignee_id === user.id) return { ok: true, assignedOnly: true };
  }
  return { ok: false, reason: "project edit access required" };
}
