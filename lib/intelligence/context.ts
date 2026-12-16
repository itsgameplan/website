import { pool } from "@/lib/db";
import { dayInZone } from "@/lib/format";
import type { AnalysisInput, ContextEmail } from "@/lib/intelligence/ai/prompt";
import { withoutRepeats } from "@/lib/intelligence/messages-text";
import { NO_SCOPE, type ApprovedScope } from "@/lib/intelligence/policy";
import type { SenderCategory, SourceType } from "@/lib/intelligence/types";

/**
 * What the AI gets to see: one project, its approved scope, its current work, and the messages of one conversation.
 * Every query is bound to that project; nothing else is ever loaded.
 */
export const MAX_EMAILS_PER_ANALYSIS = 15;
/** Above the longest comment (5,000). What is cut from a longer message is left to a person, see analysis.ts. */
export const MAX_EMAIL_CHARS = 6000;
const MAX_SCOPE_ITEMS = 60;

export type RefMessage = { id: string; text: string; sentAt?: string | null; /** set on messages this analysis may act on; absent: context only, when others are marked */ eventId?: string | null; sender?: SenderCategory; source?: SourceType };
export type Refs = {
  tasks: Map<string, { id: string; title: string; description: string; status: string; due_at: string | null; assignee_id: string | null; updated_at: string }>;
  milestones: Map<string, { id: string; title: string; due_date: string | null; updated_at: string }>;
  members: Map<string, { id: string; name: string }>;
  emails: Map<string, RefMessage>;
  project: { id: string; status: string; due_date: string | null; updated_at: string };
  scope?: ApprovedScope;
};
/** One message that may be analysed; `eventId` when it is new. */
export type Message = { id: string; eventId: string | null; source: SourceType; sender: SenderCategory; direction: string; from: string; to: string; sentAt: string | null; subject: string; text: string };

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));
const day = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : d == null ? null : String(d).slice(0, 10));
const json = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);

/** The approved scope: the latest approved revision of each plan. Plans still in review or rejected are never read. */
export async function approvedScope(projectId: string): Promise<ApprovedScope> {
  const { rows } = await pool.query<{ id: string; proposal: unknown }>(`SELECT DISTINCT ON (plan_key) id, proposal FROM project_plan_import WHERE project_id=$1 AND status='APPLIED' ORDER BY plan_key, revision DESC`, [projectId]);
  if (!rows.length) return NO_SCOPE;
  const approved: string[] = [], excluded: string[] = [];
  for (const r of rows) {
    const p = (json(r.proposal) ?? {}) as { scope?: { approved?: string[]; excluded?: string[] }; deliverables?: { title: string }[]; milestones?: { title: string; objective?: string | null }[] };
    approved.push(...(p.scope?.approved ?? []), ...(p.deliverables ?? []).map((d) => d.title), ...(p.milestones ?? []).map((m) => (m.objective ? `${m.title}: ${m.objective}` : m.title)));
    excluded.push(...(p.scope?.excluded ?? []));
  }
  const items = (list: string[], letter: string) => [...new Set(list.map((t) => t.replace(/\s+/g, " ").trim().slice(0, 240)).filter(Boolean))].slice(0, MAX_SCOPE_ITEMS).map((text, i) => ({ ref: `${letter}${i + 1}`, text }));
  return { planId: String(rows[0].id), approved: items(approved, "S"), excluded: items(excluded, "X") };
}

async function threadMessages(threadId: string, projectId: string): Promise<Message[]> {
  const { rows } = await pool.query(`SELECT m.id, m.direction, m.from_address, m.from_name, m.to_addresses, m.sent_at, m.subject, m.body_text, e.id AS event_id, e.state, e.sender_category
    FROM email_message m LEFT JOIN communication_event e ON e.email_message_id=m.id AND e.project_id=$2
    WHERE m.thread_id=$1 AND m.deleted_at IS NULL AND m.relevance='ELIGIBLE' ORDER BY (e.state='NEW') DESC NULLS LAST, CASE WHEN e.state='NEW' THEN m.sent_at END, m.sent_at DESC NULLS LAST, m.id DESC LIMIT ${MAX_EMAILS_PER_ANALYSIS}`, [threadId, projectId]);
  return rows.map((m) => ({ id: String(m.id), eventId: m.state === "NEW" ? String(m.event_id) : null, source: "EMAIL" as const, sender: (m.sender_category as SenderCategory | null) ?? (m.direction === "INBOUND" ? "OTHER" : "TEAM"), direction: String(m.direction),
    from: m.from_name ? `${m.from_name} <${m.from_address}>` : String(m.from_address), to: (m.to_addresses as string[]).slice(0, 10).join(", "), sentAt: iso(m.sent_at), subject: String(m.subject), text: String(m.body_text) })).sort(byTime);
}
const byTime = (a: Message, b: Message) => (a.sentAt ?? "").localeCompare(b.sentAt ?? "") || Number(a.id.replace(/\D/g, "")) - Number(b.id.replace(/\D/g, ""));

/**
 * The messages with their new ones marked, or null when a caller has nothing to mark (then all count as new, as a whole).
 * What a later message repeats from an earlier one without quote marks is cut, so old requests are not read as new.
 */
export async function assemble(projectId: string, messages: Message[], today = new Date()): Promise<{ input: AnalysisInput; refs: Refs }> {
  const [p, ms, ts, mem, scope] = await Promise.all([
    pool.query(`SELECT id,title,client_name,status,start_date,due_date,description,updated_at FROM project WHERE id=$1 AND archived=false`, [projectId]),
    pool.query(`SELECT id,title,due_date,updated_at FROM project_milestone WHERE project_id=$1 ORDER BY position, id LIMIT 40`, [projectId]),
    pool.query(`(SELECT id,title,description,status,due_at,assignee_id,milestone_id,updated_at FROM project_task WHERE project_id=$1 AND status<>'DONE' ORDER BY updated_at DESC LIMIT 60)
      UNION ALL (SELECT id,title,description,status,due_at,assignee_id,milestone_id,updated_at FROM project_task WHERE project_id=$1 AND status='DONE' AND completed_at > now() - interval '90 days' ORDER BY completed_at DESC LIMIT 20)`, [projectId]),
    pool.query(`SELECT u.id,u.name FROM project_member m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 ORDER BY u.name LIMIT 50`, [projectId]),
    approvedScope(projectId),
  ]);
  const project = p.rows[0];
  if (!project) throw new Error("Project not found or archived.");
  const refs: Refs = { tasks: new Map(), milestones: new Map(), members: new Map(), emails: new Map(), scope, project: { id: String(project.id), status: project.status, due_date: day(project.due_date), updated_at: iso(project.updated_at)! } };
  const memberRef = new Map<string, string>(), milestoneRef = new Map<string, string>();
  mem.rows.forEach((m, i) => { refs.members.set(`U${i + 1}`, { id: m.id, name: m.name }); memberRef.set(m.id, `U${i + 1}`); });
  ms.rows.forEach((m, i) => { refs.milestones.set(`M${i + 1}`, { id: String(m.id), title: m.title, due_date: day(m.due_date), updated_at: iso(m.updated_at)! }); milestoneRef.set(String(m.id), `M${i + 1}`); });
  ts.rows.forEach((t, i) => refs.tasks.set(`T${i + 1}`, { id: String(t.id), title: t.title, description: t.description, status: t.status, due_at: iso(t.due_at), assignee_id: t.assignee_id, updated_at: iso(t.updated_at)! }));
  const marked = messages.some((m) => m.eventId);
  const emails: ContextEmail[] = messages.map((m, i) => {
    const ref = `E${i + 1}`, text = m.eventId ? withoutRepeats(m.text, messages.slice(0, i).map((x) => x.text)) : m.text;
    refs.emails.set(ref, { id: m.id, text, sentAt: m.sentAt, eventId: m.eventId, sender: m.sender, source: m.source });
    // the sender's day, so "tomorrow" means what they meant
    const at = m.sentAt ? new Date(m.sentAt) : null;
    return { ref, channel: m.source, sender: m.sender, isNew: !marked || Boolean(m.eventId), direction: m.direction, from: m.from, to: m.to, date: at ? `${dayInZone(at)} (${at.toLocaleDateString("en-GB", { weekday: "long", timeZone: process.env.NEXT_PUBLIC_ADMIN_TIME_ZONE || "Africa/Cairo" })})` : null, subject: m.subject, text: text.slice(0, MAX_EMAIL_CHARS) };
  });
  return {
    refs,
    input: {
      today: dayInZone(today),
      project: { title: project.title, client: project.client_name, status: project.status, startDate: day(project.start_date), dueDate: day(project.due_date), description: project.description ?? "" },
      milestones: [...refs.milestones].map(([ref, m]) => ({ ref, title: m.title, due: m.due_date })),
      tasks: ts.rows.map((t, i) => ({ ref: `T${i + 1}`, title: t.title, status: t.status, due: day(t.due_at), assigneeRef: t.assignee_id ? memberRef.get(t.assignee_id) ?? null : null, milestoneRef: t.milestone_id ? milestoneRef.get(String(t.milestone_id)) ?? null : null })),
      members: [...refs.members].map(([ref, m]) => ({ ref, name: m.name })),
      scope: scope.planId ? { approved: scope.approved, excluded: scope.excluded } : null,
      emails,
    },
  };
}

/** The model input for one shared thread. */
export async function buildContext(projectId: string, threadId: string, today = new Date()) {
  return assemble(projectId, await threadMessages(threadId, projectId), today);
}

/**
 * The waiting messages of a project's discussion and website messages, with what was said just before them. Team replies a
 * client can see are context; internal comments are only read when the project allows its team discussion to be read.
 */
export async function discussionMessages(projectId: string, eventIds: string[], team: boolean): Promise<Message[]> {
  const [fresh, earlier] = await Promise.all([
    pool.query(`SELECT e.id AS event_id, e.source_type, e.sender_category, e.comment_id, e.form_message_id, COALESCE(c.created_at, e.occurred_at) AS at, c.body, COALESCE(u.name, ca.name) AS author
      FROM communication_event e LEFT JOIN project_comment c ON c.id=e.comment_id AND c.deleted_at IS NULL LEFT JOIN "user" u ON u.id=c.author_id LEFT JOIN client_account ca ON ca.id=c.client_author_id
      WHERE e.project_id=$1 AND e.id=ANY($2::bigint[])`, [projectId, eventIds]),
    pool.query(`SELECT c.id, c.body, c.created_at AS at, c.client_author_id IS NOT NULL AS client, COALESCE(u.name, ca.name) AS author FROM project_comment c LEFT JOIN "user" u ON u.id=c.author_id LEFT JOIN client_account ca ON ca.id=c.client_author_id
      WHERE c.project_id=$1 AND c.deleted_at IS NULL AND ($3 OR c.client_visible) AND NOT EXISTS (SELECT 1 FROM communication_event e WHERE e.comment_id=c.id AND e.id=ANY($2::bigint[])) ORDER BY c.id DESC LIMIT 8`, [projectId, eventIds, team]),
  ]);
  const ids = fresh.rows.filter((r) => r.form_message_id).map((r) => r.form_message_id);
  const forms = new Map((ids.length ? await pool.query(`SELECT id, name, email, message FROM form_message WHERE id=ANY($1::bigint[])`, [ids]) : { rows: [] }).rows.map((r) => [String(r.id), r]));
  const out: Message[] = [];
  for (const r of fresh.rows) {
    const form = r.form_message_id ? forms.get(String(r.form_message_id)) : null, text = form ? form.message : r.body;
    if (!text) continue;
    out.push({ id: form ? `enquiry:${r.form_message_id}` : `comment:${r.comment_id}`, eventId: String(r.event_id), source: r.source_type, sender: r.sender_category, direction: r.sender_category === "TEAM" ? "INTERNAL" : "INBOUND", from: String(form?.name ?? r.author ?? ""), to: "", sentAt: iso(r.at), subject: "", text: String(text) });
  }
  // website messages stand on their own; the discussion gives context to comments only
  if (out.some((m) => m.id.startsWith("comment:"))) for (const c of earlier.rows) out.push({ id: `comment:${c.id}`, eventId: null, source: c.client ? "PORTAL" : "DISCUSSION", sender: c.client ? "CLIENT" : "TEAM", direction: c.client ? "INBOUND" : "INTERNAL", from: String(c.author ?? ""), to: "", sentAt: iso(c.at), subject: "", text: String(c.body) });
  return out.sort(byTime);
}
