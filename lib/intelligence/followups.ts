import { createHash } from "node:crypto";
import { pool } from "@/lib/db";
import { aboutMoney } from "@/lib/intelligence/analysis";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { notifyProjectMembers } from "@/lib/intelligence/notify";

/**
 * Deterministic follow-up detection on project-shared threads: the newest message is inbound, it asks
 * something (a question mark or a request phrase), and nothing outbound followed for FOLLOW_UP_DAYS.
 * It never claims mail is definitely unanswered (the reply may have gone by phone or another mailbox) and
 * never contacts anyone: it creates a PENDING CREATE_FOLLOW_UP suggestion for a human to accept or dismiss.
 */
const FOLLOW_UP_DAYS = Number(process.env.INTELLIGENCE_FOLLOW_UP_DAYS) || 3;
const ASKS = /\?|\b(please (send|share|confirm|advise|let us know)|can you|could you|let me know|waiting for your|any update)\b/i;

export async function scanFollowUps(now = new Date()) {
  if (!intelligenceFlags().suggestions) return { created: 0 };
  const { rows } = await pool.query<{ thread_id: string; project_id: string; subject: string; message_id: string; body_text: string; sent_at: Date }>(
    `SELECT DISTINCT ON (l.thread_id, l.project_id) l.thread_id, l.project_id, t.subject, m.id AS message_id, m.body_text, m.sent_at
     FROM project_email_link l JOIN email_thread t ON t.id=l.thread_id
     JOIN project p ON p.id=l.project_id AND p.archived=false
     -- only a mailbox that still syncs: otherwise a reply sent since then is invisible here
     JOIN email_connection c ON c.id=t.connection_id AND c.status='ACTIVE' JOIN app_user_role ur ON ur.user_id=c.user_id AND ur.disabled_at IS NULL
     JOIN LATERAL (SELECT id, body_text, sent_at, direction FROM email_message WHERE thread_id=l.thread_id AND deleted_at IS NULL AND relevance='ELIGIBLE' ORDER BY sent_at DESC NULLS LAST, id DESC LIMIT 1) m ON true
     WHERE l.status='CONFIRMED' AND l.shared AND m.direction='INBOUND' AND m.sent_at < $1 AND m.sent_at > $1::timestamptz - interval '30 days'`,
    [new Date(now.getTime() - FOLLOW_UP_DAYS * 86_400_000)]);
  let created = 0;
  for (const r of rows) {
    const sentence = r.body_text.split(/(?<=[.!?])\s+|\n+/).find((s) => ASKS.test(s))?.trim();
    if (!sentence) continue;
    const quote = sentence.slice(0, 300);
    // as in analysis.ts: what a client writes about money is only for people with finance access
    const money = aboutMoney(`${r.subject} ${r.body_text}`);
    const dedupe = createHash("sha256").update(`FOLLOW_UP|${r.thread_id}|${r.message_id}`).digest("hex");
    const payload = { title: `Follow up: ${r.subject || "client email"}`.slice(0, 160), description: `The latest client message may still need a reply (no reply from this mailbox seen in ${FOLLOW_UP_DAYS}+ days; it may have been answered elsewhere).`, dueAt: null, assigneeId: null, milestoneId: null };
    const ins = await pool.query(
      `INSERT INTO ai_project_suggestion(project_id,thread_id,type,supported,title,description,original_payload,evidence,reasoning,confidence,priority,risk,dedupe_key,model,prompt_version,idempotency_key,restricted_financial,expires_at)
       SELECT $1,$2,'CREATE_FOLLOW_UP',true,$3,$4,$5::jsonb,$6::jsonb,'Deterministic rule: newest message is an inbound question with no later outbound message in this mailbox.',0.5,'NORMAL','LOW',$7,'rules','followup-1',$7,$8, now() + interval '14 days'
       WHERE NOT EXISTS (SELECT 1 FROM ai_project_suggestion WHERE project_id=$1 AND dedupe_key=$7)
       ON CONFLICT DO NOTHING RETURNING id`,
      [r.project_id, r.thread_id, payload.title, payload.description, JSON.stringify(payload), JSON.stringify([{ emailRef: "E", messageId: String(r.message_id), quote }]), dedupe, money]);
    if (ins.rowCount) {
      created++;
      await notifyProjectMembers(String(r.project_id), "AI_FOLLOW_UP", `Possible follow-up: ${r.subject || "client email"}`, `/admin/projects/${r.project_id}?tab=intelligence`, money ? { financeOnly: true } : { editorsOnly: true });
    }
  }
  return { created };
}
