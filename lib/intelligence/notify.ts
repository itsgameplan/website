import { pool } from "@/lib/db";

/**
 * Project Intelligence notifications go into the existing project_notification table (same bell, same page).
 * Grouping: while an unread notification of the same kind exists for the same user + project from the last
 * 12 hours, it is updated (count + newest title) instead of adding another row. A hard cap limits any
 * user to 30 intelligence notifications per hour.
 */
export const INTELLIGENCE_NOTIFICATION_KINDS = [
  "AI_SUGGESTION", "AI_HIGH_PRIORITY", "AI_BLOCKER", "AI_COMPLAINT", "AI_DEADLINE_RISK", "AI_SCOPE_CHANGE", "AI_FOLLOW_UP",
  "AI_TASK_CREATED", "AI_TASK_UPDATE", "AI_UNASSIGNED", "AI_SUGGESTION_APPLIED", "AI_SUGGESTION_REJECTED", "AI_DIGEST", "GMAIL_SYNC_FAILED", "GMAIL_RECONNECT",
  // the member's own mailbox (Messages → Email): a new inbound email, or one the AI brief says needs a reply
  "EMAIL_NEW", "EMAIL_REPLY_NEEDED",
  // clients' AI products (lib/telemetry/alerts.ts). One kind each: an unread one is replaced only by its own successor
  "PRODUCTION_BUDGET", "PRODUCTION_TOKENS", "PRODUCTION_FORECAST", "PRODUCTION_UNPRICED", "PRODUCTION_STALE",
] as const;
export type IntelligenceNotificationKind = (typeof INTELLIGENCE_NOTIFICATION_KINDS)[number];

const GROUP_WINDOW = "12 hours";
const HOURLY_CAP = 30;

export async function notifyUser(userId: string, projectId: string | null, kind: IntelligenceNotificationKind, title: string, href: string, db: Pick<typeof pool, "query"> = pool) {
  const recent = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM project_notification WHERE user_id=$1 AND kind LIKE 'AI\\_%' AND created_at > now() - interval '1 hour'`, [userId]);
  const grouped = await db.query<{ id: string; title: string }>(
    `SELECT id, title FROM project_notification WHERE user_id=$1 AND kind=$2 AND project_id IS NOT DISTINCT FROM $3::bigint AND read_at IS NULL AND created_at > now() - interval '${GROUP_WINDOW}' ORDER BY created_at DESC LIMIT 1`,
    [userId, kind, projectId]);
  const safeTitle = title.replace(/[\r\n]+/g, " ").slice(0, 200);
  if (grouped.rows[0]) {
    const count = Number(/\((\d+) updates\)$/.exec(grouped.rows[0].title)?.[1] ?? 1) + 1;
    await db.query(`UPDATE project_notification SET title=$2, href=$3, created_at=now() WHERE id=$1`, [grouped.rows[0].id, `${safeTitle} (${count} updates)`, href]);
    return "grouped" as const;
  }
  if ((recent.rows[0]?.n ?? 0) >= HOURLY_CAP && !kind.startsWith("PRODUCTION_")) return "rate_limited" as const;
  await db.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href) VALUES($1,$2,$3,$4,$5)`, [userId, projectId, kind, safeTitle, href]);
  return "created" as const;
}

/**
 * Notifies members of a project who may see the item. financeOnly limits recipients to people with finance
 * access to the project (OWNER/ADMIN/FINANCE members, or a PROJECT_MANAGER with the project's finance grant).
 */
export async function notifyProjectMembers(projectId: string, kind: IntelligenceNotificationKind, title: string, href: string, opts: { financeOnly?: boolean; excludeUserId?: string | null; editorsOnly?: boolean; /** this member and nobody else, if they are still on the project */ onlyUserId?: string; /** the caller's transaction */ db?: Pick<typeof pool, "query"> } = {}) {
  const db = opts.db ?? pool;
  const { rows } = await db.query<{ user_id: string }>(
    `SELECT m.user_id FROM project_member m JOIN app_user_role r ON r.user_id=m.user_id AND r.disabled_at IS NULL
     WHERE m.project_id=$1 AND m.user_id IS DISTINCT FROM $2
       AND (NOT $3 OR r.role IN ('OWNER','ADMIN','FINANCE') OR (r.role='PROJECT_MANAGER' AND m.can_view_finance))
       AND (NOT $4 OR r.role IN ('OWNER','ADMIN') OR (r.role='PROJECT_MANAGER' AND m.can_edit)) AND ($5::text IS NULL OR m.user_id=$5)`,
    [projectId, opts.excludeUserId ?? null, Boolean(opts.financeOnly), Boolean(opts.editorsOnly), opts.onlyUserId ?? null]);
  for (const r of rows) await notifyUser(r.user_id, projectId, kind, title, href, db);
  return rows.length;
}

/** Every active owner and admin: they can open any project, whether or not they are on its team. */
export async function notifyAdmins(projectId: string, kind: IntelligenceNotificationKind, title: string, href: string) {
  const { rows } = await pool.query<{ user_id: string }>(`SELECT user_id FROM app_user_role WHERE role IN ('OWNER','ADMIN') AND disabled_at IS NULL`);
  for (const r of rows) await notifyUser(r.user_id, projectId, kind, title, href);
}
