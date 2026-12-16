import { pool } from "@/lib/db";

/** What the mail sync reads from project contacts. Apart from lib/contacts.ts because the worker, which runs outside Next, can't load the project write services. */

/**
 * Tracked addresses and domains (Communications tab) of every live project this user is on, or that they added
 * themselves: approved for their Gmail import, like client contacts, so tracked mail is actually fetched.
 */
export async function projectTrackedSources(userId: string): Promise<{ addresses: string[]; domains: string[] }> {
  const { rows } = await pool.query<{ kind: string; value: string }>(
    `SELECT DISTINCT c.kind, c.value FROM project_contact c JOIN project p ON p.id=c.project_id AND p.archived=false
     WHERE c.track AND (c.tracked_by=$1 OR EXISTS (SELECT 1 FROM project_member m WHERE m.project_id=c.project_id AND m.user_id=$1)) ORDER BY c.value`, [userId]);
  return { addresses: rows.filter((r) => r.kind === "ADDRESS").map((r) => r.value), domains: rows.filter((r) => r.kind === "DOMAIN").map((r) => r.value) };
}

/** Emails of the client contacts on every live project this user is assigned to: approved for their Gmail import. */
export async function projectContactEmails(userId: string): Promise<string[]> {
  const { rows } = await pool.query<{ value: string }>(
    `SELECT DISTINCT c.value FROM project_contact c JOIN project_member m ON m.project_id=c.project_id JOIN project p ON p.id=c.project_id AND p.archived=false
     WHERE m.user_id=$1 AND c.kind='ADDRESS' ORDER BY c.value`, [userId]);
  return rows.map((r) => r.value);
}
