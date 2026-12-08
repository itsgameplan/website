import { pool } from "@/lib/db";
import { gmail } from "@/lib/intelligence/gmail-client";
import { AccessError } from "@/lib/intelligence/access";
import { withUser } from "@/lib/intelligence/http";

/** The member's own Gmail labels (names only), to pick sync labels. */
export async function GET(req: Request) {
  return withUser(req, "gmail:labels", async (user) => {
    const { rows } = await pool.query<{ id: string }>(`SELECT id FROM email_connection WHERE user_id=$1 AND status='ACTIVE'`, [user.id]);
    if (!rows[0]) throw new AccessError("Connect Gmail first.", 409);
    const res = await gmail.labels(String(rows[0].id));
    return { labels: (res.labels ?? []).filter((l) => !["SPAM", "TRASH", "DRAFT", "CHAT"].includes(l.id)).map((l) => ({ id: l.id, name: l.name, type: l.type })) };
  });
}
