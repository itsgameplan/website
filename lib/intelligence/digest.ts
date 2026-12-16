import { pool } from "@/lib/db";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { notifyUser } from "@/lib/intelligence/notify";

/**
 * Scheduled daily / weekly / management summaries. Informational only: counts of pending and applied items per
 * project the recipient can see, delivered as one notification linking to the intelligence overview. They are built
 * from suggestion metadata, never from email bodies, and never change anything.
 */
export type DigestKind = "DAILY" | "WEEKLY" | "MANAGEMENT";

export async function buildDigest(userId: string, role: string, kind: DigestKind) {
  const since = kind === "DAILY" ? "1 day" : "7 days";
  const admin = role === "OWNER" || role === "ADMIN";
  const { rows } = await pool.query<{ project_id: string; title: string; pending: number; applied: number; high: number; financial: number }>(
    `SELECT p.id AS project_id, p.title,
       count(*) FILTER (WHERE s.status='PENDING')::int AS pending,
       count(*) FILTER (WHERE s.status='APPLIED' AND s.executed_at > now() - $3::interval)::int AS applied,
       count(*) FILTER (WHERE s.status='PENDING' AND (s.priority IN ('HIGH','URGENT') OR s.risk='HIGH'))::int AS high,
       count(*) FILTER (WHERE s.status='PENDING' AND s.restricted_financial)::int AS financial
     FROM ai_project_suggestion s JOIN project p ON p.id=s.project_id AND p.archived=false
     LEFT JOIN project_member m ON m.project_id=p.id AND m.user_id=$1
     WHERE ($2 OR m.user_id IS NOT NULL) AND (NOT s.restricted_financial OR $2 OR $4='FINANCE' OR ($4='PROJECT_MANAGER' AND m.can_view_finance))
       AND (s.status='PENDING' OR s.executed_at > now() - $3::interval)
     GROUP BY p.id, p.title ORDER BY high DESC, pending DESC LIMIT 20`, [userId, admin, since, role]);
  const pending = rows.reduce((a, r) => a + r.pending, 0), applied = rows.reduce((a, r) => a + r.applied, 0), high = rows.reduce((a, r) => a + r.high, 0);
  return { kind, projects: rows, pending, applied, high };
}

export async function sendDigests(kind: DigestKind) {
  if (!intelligenceFlags().summaries) return { sent: 0 };
  const roles = kind === "MANAGEMENT" ? ["OWNER", "ADMIN"] : ["OWNER", "ADMIN", "PROJECT_MANAGER", "FINANCE", "SALES", "MEMBER"];
  const { rows } = await pool.query<{ user_id: string; role: string }>(`SELECT user_id, role FROM app_user_role WHERE disabled_at IS NULL AND role = ANY($1::text[])`, [roles]);
  let sent = 0;
  for (const u of rows) {
    const d = await buildDigest(u.user_id, u.role, kind);
    if (!d.pending && !d.applied) continue;
    const label = kind === "DAILY" ? "Daily" : kind === "WEEKLY" ? "Weekly" : "Management";
    await notifyUser(u.user_id, null, "AI_DIGEST", `${label} intelligence summary: ${d.pending} pending (${d.high} high priority), ${d.applied} applied across ${d.projects.length} project(s)`, "/admin/intelligence");
    sent++;
  }
  return { sent };
}
