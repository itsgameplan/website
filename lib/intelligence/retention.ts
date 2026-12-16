import { pool } from "@/lib/db";

/**
 * Retention and deletion. Deleting mail removes threads, messages, attachment metadata, links and analyses
 * (cascade). Suggestions already decided stay as an audit trail but lose their evidence quotes; pending ones
 * derived from the deleted mail are dismissed. Applied project changes stay (they are project records now).
 */
export const RETENTION_DAYS = Number(process.env.INTELLIGENCE_EMAIL_RETENTION_DAYS) || 365;

async function scrubSuggestions(where: string, params: unknown[]) {
  // an approver's edited version can repeat the email too
  await pool.query(`UPDATE ai_project_suggestion_decision SET edited_payload=NULL WHERE edited_payload IS NOT NULL AND suggestion_id IN (SELECT id FROM ai_project_suggestion WHERE ${where})`, params);
  await pool.query(`UPDATE ai_project_suggestion SET status=CASE WHEN status='PENDING' THEN 'DISMISSED' ELSE status END, evidence='[]'::jsonb, reasoning='', description='Source email removed.',
    original_payload=original_payload - 'note' - 'taskDescription' - 'commercialNote' - 'proposedDescription' - 'description' - 'contradictions',
    approved_payload=approved_payload - 'note' - 'taskDescription' - 'commercialNote' - 'proposedDescription' - 'description' - 'contradictions', updated_at=now() WHERE ${where}`, params);
}

/** Quotes of these threads that were added as more evidence to a suggestion from another conversation. */
async function scrubMergedEvidence(threads: string, params: unknown[], project = "true") {
  const gone = `x->>'messageId' IN (SELECT m.id::text FROM email_message m WHERE m.thread_id IN (${threads}))`;
  await pool.query(`UPDATE ai_project_suggestion s SET evidence=(SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) FROM jsonb_array_elements(s.evidence) x WHERE NOT (${gone})), updated_at=now()
    WHERE ${project} AND EXISTS (SELECT 1 FROM jsonb_array_elements(s.evidence) x WHERE ${gone})`, params);
}

/** Disconnect with "delete my data", or a member leaving: everything synced from that mailbox. */
export async function deleteConnectionData(connectionId: string) {
  await scrubSuggestions(`thread_id IN (SELECT id FROM email_thread WHERE connection_id=$1)`, [connectionId]);
  await scrubMergedEvidence(`SELECT id FROM email_thread WHERE connection_id=$1`, [connectionId]);
  await pool.query(`DELETE FROM email_thread WHERE connection_id=$1`, [connectionId]);
  await pool.query(`DELETE FROM project_matching_rule WHERE owner_user_id=(SELECT user_id FROM email_connection WHERE id=$1)`, [connectionId]);
  await pool.query(`UPDATE email_sync_state SET history_id=NULL, backfill_status='IDLE', backfill_page_token=NULL, backfill_scanned=0, backfill_imported=0, updated_at=now() WHERE connection_id=$1`, [connectionId]);
}

/** A member departing: revoke + delete their mailbox data (run from the members admin flow or the runbook). */
export async function deleteUserMailData(userId: string) {
  const { rows } = await pool.query<{ id: string }>(`SELECT id FROM email_connection WHERE user_id=$1`, [userId]);
  for (const r of rows) await deleteConnectionData(r.id);
  await pool.query(`UPDATE email_connection SET status='DISCONNECTED', refresh_token_ciphertext=NULL, access_token_ciphertext=NULL, disconnected_at=now(), updated_at=now() WHERE user_id=$1`, [userId]);
}

/** Owner withdraws one thread from a project: unshare it and dismiss pending suggestions that quote it. */
export async function withdrawThread(threadId: string, projectId: string) {
  await pool.query(`UPDATE project_email_link SET status='REJECTED', shared=false, updated_at=now() WHERE thread_id=$1 AND project_id=$2`, [threadId, projectId]);
  await removeSharedTraces(threadId, projectId);
}

/** What a project's members could read of a thread that is no longer shared with them: quotes, summaries, suggestions. */
export async function removeSharedTraces(threadId: string, projectId: string) {
  await scrubSuggestions(`thread_id=$1 AND project_id=$2`, [threadId, projectId]);
  await scrubMergedEvidence(`$1::bigint`, [threadId, projectId], `s.project_id=$2`);
  // shared again later, it is read again
  await pool.query(`DELETE FROM communication_event WHERE thread_id=$1 AND project_id=$2`, [threadId, projectId]);
  await pool.query(`DELETE FROM intelligence_analysis WHERE thread_id=$1 AND project_id=$2`, [threadId, projectId]);
}

/** Daily sweep: old mail, old OAuth states, old push receipts, finished jobs. */
export async function retentionSweep() {
  await scrubSuggestions(`thread_id IN (SELECT id FROM email_thread WHERE last_message_at < now() - ($1 || ' days')::interval)`, [String(RETENTION_DAYS)]);
  await scrubMergedEvidence(`SELECT id FROM email_thread WHERE last_message_at < now() - ($1 || ' days')::interval`, [String(RETENTION_DAYS)]);
  const threads = await pool.query(`DELETE FROM email_thread WHERE last_message_at < now() - ($1 || ' days')::interval`, [String(RETENTION_DAYS)]);
  await pool.query(`DELETE FROM email_oauth_state WHERE expires_at < now() - interval '1 day'`);
  await pool.query(`DELETE FROM gmail_push_event WHERE received_at < now() - interval '14 days'`);
  await pool.query(`DELETE FROM ai_budget_reservation WHERE expires_at < now()`);
  await pool.query(`DELETE FROM intelligence_job WHERE status IN ('SUCCEEDED','CANCELLED') AND updated_at < now() - interval '14 days'`);
  // a finished plan import keeps its proposal as history, but not the document's text
  await pool.query(`UPDATE project_plan_import SET source_text=NULL, extracts='{}'::jsonb WHERE source_text IS NOT NULL AND status IN ('APPLIED','CANCELLED','FAILED') AND updated_at < now() - interval '30 days'`);
  return { threadsDeleted: threads.rowCount ?? 0 };
}
