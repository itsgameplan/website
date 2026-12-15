import { pool } from "@/lib/db";

/** Hourly: closes suggestions past their date, and ones whose approval was cut off before it finished. */
export async function expireSuggestions() {
  const r = await pool.query(`UPDATE ai_project_suggestion SET status='EXPIRED', updated_at=now() WHERE status='PENDING' AND expires_at < now()`);
  // the server stopped while applying: whether the change was made is unknown, so a person has to look; it is never applied again
  await pool.query(`UPDATE ai_project_suggestion SET status='FAILED', execution_error='GamePlan stopped while applying this. Check the project: the change may already be there.', updated_at=now()
    WHERE status IN ('APPROVED','EXECUTING') AND updated_at < now() - interval '15 minutes'`);
  return r.rowCount ?? 0;
}
