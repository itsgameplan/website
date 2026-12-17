import { createHash } from "node:crypto";
import { projectContactEmails, projectTrackedSources } from "@/lib/contact-emails";
import { pool } from "@/lib/db";
import { parseGmailMessage, type ParsedMessage } from "@/lib/intelligence/email-parse";
import { checkEligibility, defaultPreferences, gmailQuery, type SyncPreferences } from "@/lib/intelligence/eligibility";
import { gmail, GmailApiError, historyIdGreater } from "@/lib/intelligence/gmail-client";
import { enqueue } from "@/lib/intelligence/jobs";
import { intelligenceFlags } from "@/lib/intelligence/flags";

/**
 * Sync engine. Historical backfill pages through Gmail search results that already match the member's
 * rules; incremental sync follows the History API from a persisted string cursor. Every message is
 * re-checked against the rules locally before it is stored, and nothing is sent to Claude here:
 * stored threads are queued for deterministic matching first.
 */
export const BACKFILL_PAGE_SIZE = 50;
export const BACKFILL_MAX_MESSAGES = Number(process.env.GMAIL_BACKFILL_MAX_MESSAGES) || 2000;
const internalDomains = () => (process.env.INTELLIGENCE_INTERNAL_DOMAINS ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);

type PrefRow = {
  label_ids: string[]; approved_addresses: string[]; approved_domains: string[]; selected_thread_ids: string[];
  excluded_addresses: string[]; excluded_domains: string[]; excluded_label_ids: string[]; history_start_date: Date | string;
  include_incoming: boolean; include_outgoing: boolean; allow_project_sharing: boolean; allow_ai_processing: boolean;
};
const asDate = (d: Date | string) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

export async function loadPreferences(connectionId: string): Promise<SyncPreferences> {
  const { rows } = await pool.query<PrefRow>(`SELECT * FROM email_sync_preference WHERE connection_id=$1`, [connectionId]);
  const r = rows[0];
  if (!r) return defaultPreferences();
  return {
    labelIds: r.label_ids, approvedAddresses: r.approved_addresses, approvedDomains: r.approved_domains, selectedThreadIds: r.selected_thread_ids,
    excludedAddresses: r.excluded_addresses, excludedDomains: r.excluded_domains, excludedLabelIds: r.excluded_label_ids,
    historyStartDate: asDate(r.history_start_date), includeIncoming: r.include_incoming, includeOutgoing: r.include_outgoing,
    allowProjectSharing: r.allow_project_sharing, allowAiProcessing: r.allow_ai_processing,
  };
}

/**
 * The preferences the importer actually uses: the user's own rules, plus the client contact emails of every live
 * project they are assigned to (lib/contacts.ts) as approved addresses. Computed at use time, so a contact added to
 * a project, or the user joining or leaving it, takes effect on the next sync without editing anyone's saved list.
 */
export async function effectivePreferences(connectionId: string): Promise<SyncPreferences> {
  const prefs = await loadPreferences(connectionId);
  const { rows } = await pool.query<{ user_id: string }>(`SELECT user_id FROM email_connection WHERE id=$1`, [connectionId]);
  if (!rows[0]) return prefs;
  const fromProjects = await projectContactEmails(rows[0].user_id);
  const tracked = await projectTrackedSources(rows[0].user_id);
  if (!fromProjects.length && !tracked.addresses.length && !tracked.domains.length) return prefs;
  return {
    ...prefs,
    approvedAddresses: [...new Set([...prefs.approvedAddresses.map((a) => a.toLowerCase()), ...fromProjects, ...tracked.addresses])],
    approvedDomains: [...new Set([...prefs.approvedDomains.map((d) => d.toLowerCase()), ...tracked.domains])],
  };
}

export async function savePreferences(connectionId: string, p: SyncPreferences) {
  await pool.query(`INSERT INTO email_sync_preference(connection_id,label_ids,approved_addresses,approved_domains,selected_thread_ids,excluded_addresses,excluded_domains,excluded_label_ids,history_start_date,include_incoming,include_outgoing,allow_project_sharing,allow_ai_processing,updated_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now())
    ON CONFLICT(connection_id) DO UPDATE SET label_ids=EXCLUDED.label_ids,approved_addresses=EXCLUDED.approved_addresses,approved_domains=EXCLUDED.approved_domains,selected_thread_ids=EXCLUDED.selected_thread_ids,
      excluded_addresses=EXCLUDED.excluded_addresses,excluded_domains=EXCLUDED.excluded_domains,excluded_label_ids=EXCLUDED.excluded_label_ids,history_start_date=EXCLUDED.history_start_date,
      include_incoming=EXCLUDED.include_incoming,include_outgoing=EXCLUDED.include_outgoing,allow_project_sharing=EXCLUDED.allow_project_sharing,allow_ai_processing=EXCLUDED.allow_ai_processing,updated_at=now()`,
    [connectionId, p.labelIds, p.approvedAddresses, p.approvedDomains, p.selectedThreadIds, p.excludedAddresses, p.excludedDomains, p.excludedLabelIds, p.historyStartDate, p.includeIncoming, p.includeOutgoing, p.allowProjectSharing, p.allowAiProcessing]);
}

async function connectionInfo(connectionId: string) {
  const { rows } = await pool.query<{ user_id: string; email_address: string | null; status: string; user_email: string }>(
    `SELECT c.user_id, c.email_address, c.status, u.email AS user_email FROM email_connection c JOIN "user" u ON u.id=c.user_id WHERE c.id=$1`, [connectionId]);
  return rows[0] ?? null;
}

/** Thread hash over its live messages: unchanged hash ⇒ nothing new to match or analyse. */
async function refreshThread(threadId: string) {
  const { rows } = await pool.query<{ gmail_message_id: string; body_hash: string; from_address: string; to_addresses: string[]; cc_addresses: string[]; sent_at: Date | null; subject: string }>(
    `SELECT gmail_message_id, body_hash, from_address, to_addresses, cc_addresses, sent_at, subject FROM email_message WHERE thread_id=$1 AND deleted_at IS NULL AND relevance='ELIGIBLE' ORDER BY sent_at NULLS FIRST, id`, [threadId]);
  const hash = createHash("sha256").update(rows.map((r) => `${r.gmail_message_id}:${r.body_hash}`).join("|")).digest("hex");
  const participants = [...new Set(rows.flatMap((r) => [r.from_address, ...r.to_addresses, ...r.cc_addresses]).filter(Boolean))].slice(0, 200);
  const last = rows.reduce<Date | null>((m, r) => (r.sent_at && (!m || r.sent_at > m) ? r.sent_at : m), null);
  const before = await pool.query<{ content_hash: string }>(`SELECT content_hash FROM email_thread WHERE id=$1`, [threadId]);
  await pool.query(
    `UPDATE email_thread SET content_hash=$2, participants=$3, message_count=$4, last_message_at=$5, subject=COALESCE(NULLIF($6,''),subject), updated_at=now() WHERE id=$1`,
    [threadId, hash, participants, rows.length, last, rows[0]?.subject ?? ""]);
  return { hash, changed: before.rows[0]?.content_hash !== hash, count: rows.length };
}

/** Idempotent upsert of one eligible message (and its thread + attachment metadata). */
export async function storeMessage(connectionId: string, m: ParsedMessage) {
  const thread = await pool.query<{ id: string }>(
    `INSERT INTO email_thread(connection_id,gmail_thread_id,subject) VALUES($1,$2,$3)
     ON CONFLICT(connection_id,gmail_thread_id) DO UPDATE SET updated_at=now() RETURNING id`, [connectionId, m.threadId, m.subject]);
  const threadId = thread.rows[0].id;
  const msg = await pool.query<{ id: string; inserted: boolean }>(
    `INSERT INTO email_message(connection_id,thread_id,gmail_message_id,rfc822_message_id,in_reply_to,fingerprint,direction,from_address,from_name,to_addresses,cc_addresses,subject,sent_at,label_ids,snippet,body_text,body_hash,history_id,content_flags)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
     ON CONFLICT(connection_id,gmail_message_id) DO UPDATE SET label_ids=EXCLUDED.label_ids, deleted_at=NULL, relevance='ELIGIBLE', body_text=EXCLUDED.body_text, snippet=EXCLUDED.snippet, content_flags=EXCLUDED.content_flags, updated_at=now()
     RETURNING id, (xmax = 0) AS inserted`,
    [connectionId, threadId, m.gmailId, m.rfc822MessageId, m.inReplyTo, m.fingerprint, m.direction, m.from.address, m.from.name.slice(0, 200), m.to.slice(0, 100), m.cc.slice(0, 100), m.subject, m.sentAt, m.labelIds, m.snippet, m.bodyText, m.bodyHash, m.historyId, m.hiddenContentFlags]);
  for (const a of m.attachments.slice(0, 50)) {
    await pool.query(`INSERT INTO email_attachment(message_id,part_id,gmail_attachment_id,filename,mime_type,byte_size) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(message_id,part_id) DO NOTHING`,
      [msg.rows[0].id, a.partId, a.attachmentId, a.filename, a.mimeType.slice(0, 200), a.size]);
  }
  const refreshed = await refreshThread(threadId);
  return { threadId, messageId: msg.rows[0].id, inserted: Boolean(msg.rows[0].inserted), threadChanged: refreshed.changed };
}

async function afterThreadChange(threadId: string, connectionId: string) {
  const { rows } = await pool.query<{ content_hash: string }>(`SELECT content_hash FROM email_thread WHERE id=$1`, [threadId]);
  await enqueue("MATCH_THREAD", { connectionId, payload: { threadId }, idempotencyKey: `match:${threadId}:${rows[0]?.content_hash ?? ""}` });
}

/** Fetches, parses, rule-checks and stores one Gmail message. Returns null when it is not eligible. */
export async function importMessage(connectionId: string, gmailId: string, prefs: SyncPreferences, own: string[]) {
  const raw = await gmail.getMessage(connectionId, gmailId);
  const parsed = parseGmailMessage(raw, own, internalDomains());
  const verdict = checkEligibility(parsed, prefs);
  if (!verdict.eligible) {
    // a message that stops being eligible (label change, new exclusion) is hidden, not kept around
    await pool.query(`UPDATE email_message SET relevance='EXCLUDED', body_text='', snippet='', updated_at=now() WHERE connection_id=$1 AND gmail_message_id=$2`, [connectionId, gmailId]);
    await pool.query(`DELETE FROM email_attachment WHERE message_id IN (SELECT id FROM email_message WHERE connection_id=$1 AND gmail_message_id=$2)`, [connectionId, gmailId]);
    const was = await pool.query<{ thread_id: string }>(`SELECT thread_id FROM email_message WHERE connection_id=$1 AND gmail_message_id=$2`, [connectionId, gmailId]);
    if (was.rows[0]) {
      const r = await refreshThread(String(was.rows[0].thread_id));
      if (r.changed) await afterThreadChange(String(was.rows[0].thread_id), connectionId);
    }
    return null;
  }
  const stored = await storeMessage(connectionId, parsed);
  if (stored.threadChanged) await afterThreadChange(stored.threadId, connectionId);
  // a fresh inbound email (not old mail arriving through a history import): brief it and tell the mailbox owner
  if (stored.inserted && parsed.direction === "INBOUND" && parsed.sentAt && Date.now() - parsed.sentAt.getTime() < 48 * 3600_000) {
    await enqueue("EMAIL_BRIEF", { connectionId, payload: { threadId: stored.threadId }, idempotencyKey: `brief:${stored.threadId}:${stored.messageId}` });
  }
  return stored;
}

/** One page of the historical backfill. Re-enqueues itself until done, cancelled or the limit is reached. */
export async function runBackfillPage(connectionId: string) {
  const info = await connectionInfo(connectionId);
  if (!info || info.status !== "ACTIVE") return { done: true, reason: "not connected" };
  const state = (await pool.query<{ backfill_status: string; backfill_page_token: string | null; backfill_scanned: number; history_id: string | null }>(
    `SELECT backfill_status, backfill_page_token, backfill_scanned, history_id FROM email_sync_state WHERE connection_id=$1`, [connectionId])).rows[0];
  if (!state) return { done: true, reason: "no sync state" };
  if (state.backfill_status === "CANCEL_REQUESTED") {
    await pool.query(`UPDATE email_sync_state SET backfill_status='CANCELLED', backfill_finished_at=now(), backfill_page_token=NULL, updated_at=now() WHERE connection_id=$1`, [connectionId]);
    return { done: true, reason: "cancelled" };
  }
  const prefs = await effectivePreferences(connectionId);
  const q = gmailQuery(prefs);
  if (!q) {
    await pool.query(`UPDATE email_sync_state SET backfill_status='COMPLETED', backfill_finished_at=now(), updated_at=now() WHERE connection_id=$1`, [connectionId]);
    return { done: true, reason: "no sync rules yet" };
  }
  if (!state.history_id) {
    // take the cursor BEFORE listing so nothing that arrives during the backfill is missed
    const profile = await gmail.profile(connectionId);
    await pool.query(`UPDATE email_sync_state SET history_id=$2, updated_at=now() WHERE connection_id=$1 AND history_id IS NULL`, [connectionId, String(profile.historyId)]);
  }
  await pool.query(`UPDATE email_sync_state SET backfill_status='RUNNING', backfill_started_at=COALESCE(backfill_started_at, now()), updated_at=now() WHERE connection_id=$1`, [connectionId]);
  const own = [info.email_address, info.user_email].filter(Boolean) as string[];
  const page = await gmail.listMessages(connectionId, q, state.backfill_page_token ?? undefined, BACKFILL_PAGE_SIZE);
  let imported = 0;
  for (const m of page.messages ?? []) {
    try { if (await importMessage(connectionId, m.id, prefs, own)) imported++; }
    catch (error) {
      if (error instanceof GmailApiError && error.code === "not_found") continue; // deleted meanwhile
      throw error; // the job retries from the same page token; stored messages are upserts
    }
  }
  const scanned = state.backfill_scanned + (page.messages?.length ?? 0);
  const more = Boolean(page.nextPageToken) && scanned < BACKFILL_MAX_MESSAGES;
  // someone may have pressed Cancel while this page was read: the request stays, and the next run ends the import
  await pool.query(`UPDATE email_sync_state SET backfill_page_token=$2, backfill_scanned=$3, backfill_imported=backfill_imported+$4, backfill_status=CASE WHEN backfill_status='CANCEL_REQUESTED' AND $5='RUNNING' THEN backfill_status ELSE $5 END,
      backfill_finished_at=CASE WHEN $5='COMPLETED' THEN now() ELSE NULL END, consecutive_failures=0, last_error=NULL, updated_at=now() WHERE connection_id=$1`,
    [connectionId, more ? page.nextPageToken : null, scanned, imported, more ? "RUNNING" : "COMPLETED"]);
  await pool.query(`UPDATE email_connection SET last_sync_at=now(), updated_at=now() WHERE id=$1`, [connectionId]);
  if (more) await enqueue("GMAIL_BACKFILL", { connectionId, idempotencyKey: `backfill:${connectionId}:${scanned}` });
  return { done: !more, scanned, imported };
}

export async function startBackfill(connectionId: string) {
  await pool.query(`UPDATE email_sync_state SET backfill_status='RUNNING', backfill_page_token=NULL, backfill_scanned=0, backfill_imported=0, backfill_started_at=now(), backfill_finished_at=NULL, updated_at=now() WHERE connection_id=$1`, [connectionId]);
  return enqueue("GMAIL_BACKFILL", { connectionId, idempotencyKey: `backfill:${connectionId}:0` });
}

export async function cancelBackfill(connectionId: string) {
  await pool.query(`UPDATE email_sync_state SET backfill_status='CANCEL_REQUESTED', updated_at=now() WHERE connection_id=$1 AND backfill_status='RUNNING'`, [connectionId]);
}

const MAX_INCREMENTAL_WORK = Number(process.env.GMAIL_INCREMENTAL_MAX_MESSAGES) || 150;

/** Forward-only: a late or out-of-order notification can never move the cursor back. */
async function saveCursor(connectionId: string, historyId: string) {
  await pool.query(`UPDATE email_sync_state SET history_id=CASE WHEN history_id IS NULL OR (history_id ~ '^[0-9]+$' AND $2 ~ '^[0-9]+$' AND $2::numeric > history_id::numeric) THEN $2 ELSE history_id END,
    updated_at=now() WHERE connection_id=$1`, [connectionId, historyId]);
}

/**
 * Incremental sync from the stored cursor. Safe to run concurrently with push notifications and polls:
 * message imports are upserts and the cursor only ever moves forward. An expired cursor (404) triggers a
 * controlled resync: a fresh cursor plus a bounded backfill over the member's rules.
 */
export async function runIncremental(connectionId: string) {
  const info = await connectionInfo(connectionId);
  if (!info || info.status !== "ACTIVE") return { done: true, reason: "not connected" };
  const cursor = (await pool.query<{ history_id: string | null }>(`SELECT history_id FROM email_sync_state WHERE connection_id=$1`, [connectionId])).rows[0]?.history_id;
  if (!cursor) { await startBackfill(connectionId); return { done: true, reason: "no cursor, backfill started" }; }
  const prefs = await effectivePreferences(connectionId);
  const own = [info.email_address, info.user_email].filter(Boolean) as string[];
  let pageToken: string | undefined;
  let latest = cursor;
  let changes = 0, work = 0;
  const seen = new Set<string>();
  try {
    pages: do {
      const page = await gmail.history(connectionId, cursor, pageToken);
      // records are processed in order and the cursor advances per record, so a large backlog is split
      // across jobs (MAX_INCREMENTAL_WORK) instead of restarting from the same cursor after a timeout
      for (const h of page.history ?? []) {
        if (work >= MAX_INCREMENTAL_WORK) {
          await saveCursor(connectionId, latest);
          await enqueue("GMAIL_INCREMENTAL", { connectionId, idempotencyKey: `incremental:${connectionId}:from:${latest}` });
          return { done: false, changes, continuedFrom: latest };
        }
        for (const d of h.messagesDeleted ?? []) {
          const r = await pool.query<{ thread_id: string }>(`UPDATE email_message SET deleted_at=now(), updated_at=now() WHERE connection_id=$1 AND gmail_message_id=$2 AND deleted_at IS NULL RETURNING thread_id`, [connectionId, d.message.id]);
          if (r.rows[0]) { await refreshThread(r.rows[0].thread_id); changes++; }
          seen.add(d.message.id);
        }
        for (const m of [...(h.messagesAdded ?? []), ...(h.labelsAdded ?? []), ...(h.labelsRemoved ?? [])]) {
          const id = m.message.id;
          if (seen.has(id)) continue;
          seen.add(id); work++;
          try { await importMessage(connectionId, id, prefs, own); changes++; }
          catch (error) { if (!(error instanceof GmailApiError && error.code === "not_found")) throw error; }
        }
        if (h.id && historyIdGreater(String(h.id), latest)) latest = String(h.id);
      }
      if (page.historyId && !page.nextPageToken && historyIdGreater(String(page.historyId), latest)) latest = String(page.historyId);
      pageToken = page.nextPageToken;
      if (!pageToken) break pages;
    } while (pageToken);
  } catch (error) {
    if (error instanceof GmailApiError && error.code === "history_expired") {
      const profile = await gmail.profile(connectionId);
      await pool.query(`UPDATE email_sync_state SET history_id=$2, updated_at=now() WHERE connection_id=$1`, [connectionId, String(profile.historyId)]);
      await startBackfill(connectionId);
      return { done: true, reason: "cursor expired, controlled resync started" };
    }
    // keep progress made before the failure
    if (latest !== cursor) await saveCursor(connectionId, latest);
    throw error;
  }
  await saveCursor(connectionId, latest);
  await pool.query(`UPDATE email_sync_state SET last_incremental_at=now(), consecutive_failures=0, last_error=NULL, updated_at=now() WHERE connection_id=$1`, [connectionId]);
  await pool.query(`UPDATE email_connection SET last_sync_at=now(), updated_at=now() WHERE id=$1`, [connectionId]);
  return { done: true, changes };
}

/** Registers or renews the Gmail push watch (expires after 7 days; renewed daily). */
export async function renewWatch(connectionId: string) {
  if (!intelligenceFlags().gmailPush) return { skipped: true };
  const prefs = await effectivePreferences(connectionId);
  const res = await gmail.watch(connectionId, process.env.GMAIL_PUBSUB_TOPIC!, prefs.labelIds.length && !prefs.approvedAddresses.length && !prefs.approvedDomains.length ? prefs.labelIds : undefined);
  await pool.query(`UPDATE email_sync_state SET watch_expiration=$2, history_id=COALESCE(history_id,$3), updated_at=now() WHERE connection_id=$1`, [connectionId, new Date(Number(res.expiration)), String(res.historyId)]);
  return { expiration: res.expiration };
}

/** An import whose job is gone (it failed for good, or was cancelled) must not look as if it were still running. */
export async function closeStalledBackfills() {
  const r = await pool.query(`UPDATE email_sync_state s SET backfill_status=CASE WHEN backfill_status='CANCEL_REQUESTED' THEN 'CANCELLED' ELSE 'FAILED' END, backfill_finished_at=now(), updated_at=now()
    WHERE backfill_status IN ('RUNNING','CANCEL_REQUESTED') AND updated_at < now() - interval '5 minutes'
      AND NOT EXISTS (SELECT 1 FROM intelligence_job j WHERE j.connection_id=s.connection_id AND j.kind='GMAIL_BACKFILL' AND j.status IN ('QUEUED','RUNNING'))`);
  return r.rowCount ?? 0;
}

export async function recordSyncFailure(connectionId: string, message: string) {
  const { rows } = await pool.query<{ consecutive_failures: number; user_id: string }>(
    `UPDATE email_sync_state s SET consecutive_failures=consecutive_failures+1, last_error=$2, updated_at=now() FROM email_connection c WHERE s.connection_id=$1 AND c.id=s.connection_id RETURNING s.consecutive_failures, c.user_id`, [connectionId, message.slice(0, 300)]);
  if (rows[0]?.consecutive_failures === 3) {
    const { notifyUser } = await import("@/lib/intelligence/notify");
    await notifyUser(rows[0].user_id, null, "GMAIL_SYNC_FAILED", "Gmail sync is failing; GamePlan will keep retrying", "/admin/settings/email");
  }
}
