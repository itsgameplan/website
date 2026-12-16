import { pool } from "@/lib/db";
import { scoreThread, type MatchResult, type ProjectFacts, type ProjectRule, type SemanticHint } from "@/lib/intelligence/matching";
import { enqueue } from "@/lib/intelligence/jobs";
import { notifyUser } from "@/lib/intelligence/notify";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { MATCH_THRESHOLDS } from "@/lib/intelligence/types";

/**
 * Loads the facts for one thread, scores it, and records the outcome. Results are visible only to the mailbox
 * owner until a link is CONFIRMED and shared. Existing CONFIRMED / REJECTED links are never overwritten.
 */
export const internalDomains = () => (process.env.INTELLIGENCE_INTERNAL_DOMAINS ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);

export async function loadProjectFacts(threadId: string | null): Promise<ProjectFacts[]> {
  const projects = await pool.query<{ id: string; slug: string; title: string; client_name: string }>(`SELECT id, slug, title, client_name FROM project WHERE archived=false AND status <> 'CANCELLED' ORDER BY id LIMIT 2000`);
  if (!projects.rows.length) return [];
  const ids = projects.rows.map((p) => p.id);
  const [contacts, rules, tasks, members, links] = await Promise.all([
    pool.query<{ project_id: string; kind: "ADDRESS" | "DOMAIN"; value: string; track: boolean; tracked_by: string | null }>(`SELECT project_id, kind, value, track, tracked_by FROM project_contact WHERE project_id = ANY($1::bigint[])`, [ids]),
    pool.query<{ project_id: string; kind: string; value: string; auto_share: boolean; owner_user_id: string | null }>(`SELECT project_id, kind, value, auto_share, owner_user_id FROM project_matching_rule WHERE project_id = ANY($1::bigint[])`, [ids]),
    pool.query<{ project_id: string; title: string }>(`SELECT project_id, title FROM project_task WHERE project_id = ANY($1::bigint[]) AND status <> 'DONE' ORDER BY updated_at DESC LIMIT 5000`, [ids]),
    pool.query<{ project_id: string; user_id: string }>(`SELECT project_id, user_id FROM project_member WHERE project_id = ANY($1::bigint[])`, [ids]),
    threadId ? pool.query<{ project_id: string; status: "CONFIRMED" | "REJECTED" | "SUGGESTED" }>(`SELECT project_id, status FROM project_email_link WHERE thread_id=$1`, [threadId]) : Promise.resolve({ rows: [] as { project_id: string; status: "CONFIRMED" | "REJECTED" | "SUGGESTED" }[] }),
  ]);
  const by = <T extends { project_id: string }>(rows: T[]) => { const m = new Map<string, T[]>(); for (const r of rows) m.set(String(r.project_id), [...(m.get(String(r.project_id)) ?? []), r]); return m; };
  const c = by(contacts.rows), r = by(rules.rows), t = by(tasks.rows), mem = by(members.rows), l = by(links.rows);
  return projects.rows.map((p) => {
    const id = String(p.id);
    return {
      id, slug: p.slug, title: p.title, clientName: p.client_name,
      contactAddresses: (c.get(id) ?? []).filter((x) => x.kind === "ADDRESS").map((x) => x.value),
      contactDomains: (c.get(id) ?? []).filter((x) => x.kind === "DOMAIN").map((x) => x.value),
      tracked: (c.get(id) ?? []).filter((x) => x.track).map((x) => ({ kind: x.kind, value: x.value, by: x.tracked_by })),
      rules: (r.get(id) ?? []).map((x): ProjectRule => ({ kind: x.kind, value: x.value, autoShare: x.auto_share, ownerUserId: x.owner_user_id })),
      taskTitles: (t.get(id) ?? []).map((x) => x.title),
      memberIds: (mem.get(id) ?? []).map((x) => x.user_id),
      existingLink: l.get(id)?.[0]?.status ?? null,
    };
  });
}

export async function threadFacts(threadId: string) {
  const { rows } = await pool.query<{ connection_id: string; gmail_thread_id: string; subject: string; participants: string[]; user_id: string; email_address: string | null; user_email: string; allow_project_sharing: boolean; content_hash: string; match_state: string }>(
    `SELECT t.connection_id, t.gmail_thread_id, t.subject, t.participants, t.content_hash, t.match_state, c.user_id, c.email_address, u.email AS user_email, COALESCE(p.allow_project_sharing,false) AS allow_project_sharing
     FROM email_thread t JOIN email_connection c ON c.id=t.connection_id JOIN "user" u ON u.id=c.user_id LEFT JOIN email_sync_preference p ON p.connection_id=c.id WHERE t.id=$1`, [threadId]);
  const t = rows[0];
  if (!t) return null;
  const msgs = await pool.query<{ body_text: string; label_ids: string[] }>(`SELECT body_text, label_ids FROM email_message WHERE thread_id=$1 AND deleted_at IS NULL AND relevance='ELIGIBLE' ORDER BY sent_at DESC NULLS LAST LIMIT 20`, [threadId]);
  return {
    row: t,
    facts: {
      gmailThreadId: t.gmail_thread_id, subject: t.subject, text: msgs.rows.map((m) => m.body_text).join("\n\n").slice(0, 8000),
      participants: t.participants, labelIds: [...new Set(msgs.rows.flatMap((m) => m.label_ids))],
      ownerUserId: t.user_id, ownerAddresses: [t.email_address, t.user_email].filter(Boolean) as string[], ownerAllowsSharing: t.allow_project_sharing,
      internalDomains: internalDomains(),
    },
  };
}

export async function matchThread(threadId: string, semantic: SemanticHint[] = []): Promise<MatchResult | null> {
  const loaded = await threadFacts(threadId);
  if (!loaded) return null;
  const { row, facts } = loaded;
  const ignore = await pool.query<{ kind: string; value: string; auto_share: boolean; owner_user_id: string | null }>(
    `SELECT kind, value, auto_share, owner_user_id FROM project_matching_rule WHERE project_id IS NULL AND owner_user_id=$1 AND kind LIKE 'IGNORE\\_%'`, [row.user_id]);
  // a thread its owner filed under a project stays there, even when they ignore that sender or once ignored the thread
  const filed = await pool.query(`SELECT 1 FROM email_thread t JOIN project_email_link l ON l.thread_id=t.id AND l.status='CONFIRMED' WHERE t.id=$1 AND t.match_state='ASSIGNED' LIMIT 1`, [threadId]);
  const result = scoreThread(facts, await loadProjectFacts(threadId), (filed.rowCount ? [] : ignore.rows).map((r) => ({ kind: r.kind, value: r.value, autoShare: r.auto_share, ownerUserId: r.owner_user_id })), semantic);

  if (result.action === "IGNORE") {
    await pool.query(`UPDATE email_thread SET match_state='IGNORED', ignored_at=now(), updated_at=now() WHERE id=$1`, [threadId]);
    return result;
  }
  for (const c of result.candidates.filter((c) => c.score >= MATCH_THRESHOLDS.suggest)) {
    const auto = result.autoAssign.includes(c.projectId);
    const reasons = JSON.stringify(c.signals.map((s) => ({ kind: s.kind, detail: s.detail, score: s.score })));
    await pool.query(`INSERT INTO project_email_link(project_id,thread_id,status,source,score,reasons,shared,decided_at)
        VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,CASE WHEN $3='CONFIRMED' THEN now() ELSE NULL END)
        ON CONFLICT(project_id,thread_id) DO UPDATE SET score=EXCLUDED.score, reasons=EXCLUDED.reasons, updated_at=now(),
          status=CASE WHEN project_email_link.status='SUGGESTED' AND EXCLUDED.status='CONFIRMED' THEN 'CONFIRMED' ELSE project_email_link.status END,
          shared=project_email_link.shared OR (project_email_link.status='SUGGESTED' AND EXCLUDED.shared)`,
      [c.projectId, threadId, auto ? "CONFIRMED" : "SUGGESTED", c.signals.some((s) => s.kind === "SEMANTIC") && !c.deterministic ? "AI" : auto ? "RULE" : "AUTO", c.score, reasons, auto]);
  }
  const links = await pool.query<{ status: string; shared: boolean; project_id: string }>(`SELECT status, shared, project_id FROM project_email_link WHERE thread_id=$1`, [threadId]);
  const assigned = links.rows.some((l) => l.status === "CONFIRMED");
  const suggested = links.rows.some((l) => l.status === "SUGGESTED");
  await pool.query(`UPDATE email_thread SET match_state=$2, privacy_tier=CASE WHEN $3 THEN 'PROJECT_SHARED' ELSE privacy_tier END, updated_at=now() WHERE id=$1 AND match_state <> 'IGNORED'`,
    [threadId, assigned ? "ASSIGNED" : suggested ? "SUGGESTED" : "UNASSIGNED", links.rows.some((l) => l.status === "CONFIRMED" && l.shared)]);
  // newly unsure where this belongs: the mailbox owner, and nobody else, is asked. Grouped, so a first sync asks once.
  if (!assigned && suggested && ["PENDING", "UNASSIGNED"].includes(row.match_state)) await notifyUser(row.user_id, null, "AI_UNASSIGNED", "Email that may belong to a project needs your decision", "/admin/intelligence?tab=unassigned");
  if (intelligenceFlags().claudeEmailProcessing) {
    for (const l of links.rows.filter((l) => l.status === "CONFIRMED" && l.shared)) {
      await enqueue("ANALYZE_THREAD", { connectionId: row.connection_id, payload: { threadId, projectId: String(l.project_id) }, idempotencyKey: `analyze:${threadId}:${l.project_id}:${row.content_hash}` });
    }
  }
  return result;
}
