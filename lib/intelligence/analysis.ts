import { createHash } from "node:crypto";
import { pool } from "@/lib/db";
import type { AnalysisInput, ContextEmail } from "@/lib/intelligence/ai/prompt";
import { PROMPT_VERSION, type AiSuggestion, type ThreadAnalysis } from "@/lib/intelligence/ai/schemas";
import { AiBusyError, BudgetExceededError, getProvider, meteredCall, type Tier } from "@/lib/intelligence/ai/provider";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { nextStatuses, SUGGESTED_STATUSES } from "@/lib/project-lifecycle";
import { isExecutable, type SuggestionType } from "@/lib/intelligence/types";
import { notifyProjectMembers } from "@/lib/intelligence/notify";

/**
 * Thread → (authorised, minimal) context → Claude → verified suggestions. Analysis never mutates project data;
 * it only writes intelligence_analysis, ai_usage_record and PENDING ai_project_suggestion rows.
 */
export const MAX_EMAILS_PER_ANALYSIS = 15;
export const MAX_EMAIL_CHARS = 4000;
const SUGGESTION_TTL_DAYS = Number(process.env.INTELLIGENCE_SUGGESTION_TTL_DAYS) || 30;
const SENSITIVE = ["CONTRACTUAL", "FINANCIAL", "PAYMENT_CLAIM", "SCOPE_CHANGE", "COMPLAINT"];

export type Refs = {
  tasks: Map<string, { id: string; title: string; description: string; status: string; due_at: string | null; assignee_id: string | null; updated_at: string }>;
  milestones: Map<string, { id: string; title: string; due_date: string | null; updated_at: string }>;
  members: Map<string, { id: string; name: string }>;
  emails: Map<string, { id: string; text: string }>;
  project: { id: string; status: string; due_date: string | null; updated_at: string };
};

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));
const day = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : d == null ? null : String(d).slice(0, 10));

/** Builds the model input from rows the analysis is authorised to use: one project, one shared thread. */
export async function buildContext(projectId: string, threadId: string, today = new Date()): Promise<{ input: AnalysisInput; refs: Refs }> {
  const [p, ms, ts, mem, msgs] = await Promise.all([
    pool.query(`SELECT id,title,client_name,status,start_date,due_date,description,updated_at FROM project WHERE id=$1 AND archived=false`, [projectId]),
    pool.query(`SELECT id,title,due_date,updated_at FROM project_milestone WHERE project_id=$1 ORDER BY position, id LIMIT 40`, [projectId]),
    pool.query(`SELECT id,title,description,status,due_at,assignee_id,milestone_id,updated_at FROM project_task WHERE project_id=$1 AND status<>'DONE' ORDER BY updated_at DESC LIMIT 60`, [projectId]),
    pool.query(`SELECT u.id,u.name FROM project_member m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 ORDER BY u.name LIMIT 50`, [projectId]),
    pool.query(`SELECT id,direction,from_address,from_name,to_addresses,sent_at,subject,body_text FROM email_message WHERE thread_id=$1 AND deleted_at IS NULL AND relevance='ELIGIBLE' ORDER BY sent_at DESC NULLS LAST, id DESC LIMIT ${MAX_EMAILS_PER_ANALYSIS}`, [threadId]),
  ]);
  const project = p.rows[0];
  if (!project) throw new Error("Project not found or archived.");
  const refs: Refs = { tasks: new Map(), milestones: new Map(), members: new Map(), emails: new Map(), project: { id: String(project.id), status: project.status, due_date: day(project.due_date), updated_at: iso(project.updated_at)! } };
  const memberRef = new Map<string, string>(), milestoneRef = new Map<string, string>();
  mem.rows.forEach((m, i) => { refs.members.set(`U${i + 1}`, { id: m.id, name: m.name }); memberRef.set(m.id, `U${i + 1}`); });
  ms.rows.forEach((m, i) => { refs.milestones.set(`M${i + 1}`, { id: String(m.id), title: m.title, due_date: day(m.due_date), updated_at: iso(m.updated_at)! }); milestoneRef.set(String(m.id), `M${i + 1}`); });
  ts.rows.forEach((t, i) => refs.tasks.set(`T${i + 1}`, { id: String(t.id), title: t.title, description: t.description, status: t.status, due_at: iso(t.due_at), assignee_id: t.assignee_id, updated_at: iso(t.updated_at)! }));
  const emails: ContextEmail[] = msgs.rows.reverse().map((m, i) => {
    const ref = `E${i + 1}`;
    refs.emails.set(ref, { id: String(m.id), text: m.body_text });
    return { ref, direction: m.direction, from: m.from_name ? `${m.from_name} <${m.from_address}>` : m.from_address, to: (m.to_addresses as string[]).slice(0, 10).join(", "), date: iso(m.sent_at), subject: m.subject, text: (m.body_text as string).slice(0, MAX_EMAIL_CHARS) };
  });
  return {
    refs,
    input: {
      today: today.toISOString().slice(0, 10),
      project: { title: project.title, client: project.client_name, status: project.status, startDate: day(project.start_date), dueDate: day(project.due_date), description: project.description ?? "" },
      milestones: [...refs.milestones].map(([ref, m]) => ({ ref, title: m.title, due: m.due_date })),
      tasks: ts.rows.map((t, i) => ({ ref: `T${i + 1}`, title: t.title, status: t.status, due: day(t.due_at), assigneeRef: t.assignee_id ? memberRef.get(t.assignee_id) ?? null : null, milestoneRef: t.milestone_id ? milestoneRef.get(String(t.milestone_id)) ?? null : null })),
      members: [...refs.members].map(([ref, m]) => ({ ref, name: m.name })),
      emails,
    },
  };
}

/* ───────────────────────── verification ───────────────────────── */

export type VerifiedSuggestion = {
  type: SuggestionType; supported: boolean; title: string; description: string;
  targetType: "task" | "milestone" | "project" | null; targetId: string | null;
  payload: Record<string, unknown>; currentSnapshot: Record<string, unknown> | null;
  evidence: { emailRef: string; messageId: string; quote: string }[];
  reasoning: string; confidence: number; priority: string; risk: string;
  restrictedFinancial: boolean; contractual: boolean; dedupeKey: string;
};
export type Rejection = { type: string; title: string; reason: string };

const squash = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A proposed date must be visible in the evidence: ISO form, or its month name and day number. */
export function dateEvidenced(date: string, quotes: string[]) {
  // a real calendar date only (Date.parse accepts 2026-02-30)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) return false;
  const text = squash(quotes.join(" "));
  if (text.includes(date)) return true;
  const [y, m, d] = date.split("-").map(Number);
  const mon = MONTH_NAMES[m - 1], day = `0?${d}(?:st|nd|rd|th)?`;
  // day and month must be written together ("March 5", "5th of March", "5/3", "3/5"); an explicit year must match
  const forms = [
    new RegExp(`\\b${mon}[a-z]*\\.?\\s+${day}(?!\\d)(?:,?\\s*(\\d{4}))?`, "g"),
    new RegExp(`(?<!\\d)${day}\\s+(?:of\\s+)?${mon}[a-z]*\\.?(?:,?\\s*(\\d{4}))?`, "g"),
    new RegExp(`(?<![\\d/.])(?:0?${d}[/.]0?${m}|0?${m}[/.]0?${d})(?:[/.](\\d{4}|\\d{2}))?(?![\\d])`, "g"),
  ];
  for (const re of forms) for (const hit of text.matchAll(re)) {
    const yr = hit[1];
    if (!yr || Number(yr.length === 2 ? `20${yr}` : yr) === y) return true;
  }
  return false;
}

const MONEY = /(?:[$€£]|\b(?:usd|egp|eur|gbp|aed|sar)\b)\s?\d[\d,.]*|\d[\d,.]*\s?(?:usd|egp|eur|gbp|aed|sar|k\b|m\b)/gi;
/** Any amount in the suggestion text must appear verbatim (digits) in the evidence. */
export function amountsEvidenced(texts: string[], quotes: string[]) {
  // compare amounts as numbers, not substrings ($500 must not be "evidenced" by $5,000)
  const value = (raw: string) => {
    const n = Number(raw.replace(/[^\d.]/g, "").replace(/\.$/, ""));
    const unit = /\dk\b|\sk\b/i.test(raw) ? 1e3 : /\dm\b|\sm\b/i.test(raw) ? 1e6 : 1;
    return Number.isFinite(n) ? Math.round(n * unit * 100) / 100 : NaN;
  };
  const known = new Set<number>();
  for (const q of quotes) for (const hit of q.match(/\d[\d,]*(?:\.\d+)?(?:\s?[km]\b)?/gi) ?? []) {
    known.add(value(hit));
    known.add(value(hit.replace(/\s?[km]$/i, "")));
  }
  for (const t of texts) for (const m of t.match(MONEY) ?? []) {
    const v = value(m);
    if (!Number.isNaN(v) && v > 0 && !known.has(v)) return false;
  }
  return true;
}

const TASK_STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"];
const NOTE_TYPES: SuggestionType[] = ["ADD_PROJECT_NOTE", "RECORD_CLIENT_DECISION", "RECORD_APPROVAL", "ADD_PROJECT_RISK", "FLAG_SCOPE_CHANGE", "FLAG_FINANCIAL_EVENT", "UPDATE_PROJECT_PROGRESS", "LINK_DOCUMENT"];
const clip = (s: string | null | undefined, n: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function verifySuggestions(output: ThreadAnalysis, refs: Refs): { accepted: VerifiedSuggestion[]; rejected: Rejection[] } {
  const accepted: VerifiedSuggestion[] = [], rejected: Rejection[] = [];
  const reject = (s: AiSuggestion, reason: string) => rejected.push({ type: s.type, title: clip(s.title, 120), reason });
  for (const s of output.suggestions.slice(0, 20)) {
    // 1. evidence: verbatim quotes from emails that were actually in the input
    const evidence = s.evidence.flatMap((e) => {
      const email = refs.emails.get(e.messageRef);
      const quote = clip(e.quote, 300);
      return email && quote.length >= 3 && squash(email.text).includes(squash(quote)) ? [{ emailRef: e.messageRef, messageId: email.id, quote }] : [];
    });
    if (!evidence.length) { reject(s, "no verifiable evidence quote"); continue; }
    const quotes = evidence.map((e) => e.quote);
    // 2. ids: every ref must map to an authorised row of this project
    const task = s.targetTaskRef ? refs.tasks.get(s.targetTaskRef) : null;
    const milestone = s.targetMilestoneRef ? refs.milestones.get(s.targetMilestoneRef) : null;
    if (s.targetTaskRef && !task) { reject(s, "unknown task reference"); continue; }
    if (s.targetMilestoneRef && !milestone) { reject(s, "unknown milestone reference"); continue; }
    const assignee = s.proposedAssigneeRef ? refs.members.get(s.proposedAssigneeRef) : null;
    if (s.proposedAssigneeRef && !assignee) { reject(s, "unknown member reference"); continue; }
    // 3. dates and amounts must come from the email, never from the model
    const date = s.proposedDate && /^\d{4}-\d{2}-\d{2}$/.test(s.proposedDate) ? s.proposedDate : null;
    if (s.proposedDate && (!date || !dateEvidenced(date, quotes))) { reject(s, "date not present in evidence"); continue; }
    if (!amountsEvidenced([s.title, s.description, s.commercialNote ?? ""], quotes)) { reject(s, "amount not present in evidence"); continue; }
    const confidence = Math.max(0, Math.min(1, Number.isFinite(s.confidence) ? s.confidence : 0));
    if (confidence < 0.3) { reject(s, "confidence too low"); continue; }

    const meta = { dateIsCommitment: Boolean(date && s.dateIsCommitment), scopeImpact: s.scopeImpact, financialImpact: s.financialImpact, commercialNote: clip(s.commercialNote, 300) || null, contradictions: s.contradictions.slice(0, 5).map((c) => clip(c, 200)) };
    let targetType: VerifiedSuggestion["targetType"] = null, targetId: string | null = null, snapshot: Record<string, unknown> | null = null;
    let payload: Record<string, unknown> = {};
    const taskSnap = (t: NonNullable<typeof task>) => ({ title: t.title, description: t.description, status: t.status, due_at: t.due_at, assignee_id: t.assignee_id, updated_at: t.updated_at });
    const needTask = () => { if (!task) { reject(s, "needs an existing task"); return false; } targetType = "task"; targetId = task.id; snapshot = taskSnap(task); return true; };
    switch (s.type) {
      case "CREATE_TASK": case "CREATE_FOLLOW_UP": {
        const title = clip(s.proposedTitle || s.title, 160);
        if (!title) { reject(s, "missing task title"); continue; }
        payload = { title: s.type === "CREATE_FOLLOW_UP" && !/^follow up/i.test(title) ? `Follow up: ${title}`.slice(0, 160) : title, description: clip(s.proposedDescription || s.description, 3000), dueAt: date, assigneeId: assignee?.id ?? null, milestoneId: milestone?.id ?? null };
        break;
      }
      case "UPDATE_TASK":
        if (!needTask()) continue;
        if (!s.proposedTitle && !s.proposedDescription) { reject(s, "nothing to update"); continue; }
        payload = { ...(s.proposedTitle ? { title: clip(s.proposedTitle, 160) } : {}), ...(s.proposedDescription ? { description: clip(s.proposedDescription, 3000) } : {}) };
        break;
      case "CHANGE_TASK_STATUS":
        if (!needTask()) continue;
        if (!s.proposedStatus || !TASK_STATUSES.includes(s.proposedStatus)) { reject(s, "invalid task status"); continue; }
        if (s.proposedStatus === task!.status) { reject(s, "already in that status"); continue; }
        payload = { status: s.proposedStatus };
        break;
      case "ASSIGN_TASK":
        if (!needTask()) continue;
        if (!assignee) { reject(s, "no justified assignee"); continue; }
        if (assignee.id === task!.assignee_id) { reject(s, "already assigned"); continue; }
        payload = { assigneeId: assignee.id };
        break;
      case "CHANGE_TASK_DEADLINE":
        if (!needTask()) continue;
        if (!date) { reject(s, "no evidenced date"); continue; }
        payload = { dueAt: `${date}T17:00:00.000Z` };
        break;
      case "CHANGE_PROJECT_STATUS":
        if (!s.proposedStatus || !SUGGESTED_STATUSES.includes(s.proposedStatus)) { reject(s, "project status not allowed"); continue; }
        if (s.proposedStatus === refs.project.status) { reject(s, "already in that status"); continue; }
        if (!nextStatuses(refs.project.status, true).some((next) => next === s.proposedStatus)) { reject(s, "not a possible next status"); continue; }
        targetType = "project"; targetId = refs.project.id; snapshot = { status: refs.project.status, due_date: refs.project.due_date, updated_at: refs.project.updated_at };
        payload = { status: s.proposedStatus };
        break;
      case "CHANGE_PROJECT_DEADLINE":
        if (!date) { reject(s, "no evidenced date"); continue; }
        targetType = "project"; targetId = refs.project.id; snapshot = { status: refs.project.status, due_date: refs.project.due_date, updated_at: refs.project.updated_at };
        payload = { dueDate: date };
        break;
      case "UPDATE_MILESTONE":
        if (!milestone) { reject(s, "needs an existing milestone"); continue; }
        if (!date && !s.proposedTitle) { reject(s, "nothing to update"); continue; }
        targetType = "milestone"; targetId = milestone.id; snapshot = { title: milestone.title, due_date: milestone.due_date, updated_at: milestone.updated_at };
        payload = { ...(date ? { dueDate: date } : {}), ...(s.proposedTitle ? { title: clip(s.proposedTitle, 160) } : {}) };
        break;
      case "ADD_BLOCKER":
        payload = { note: clip(s.description || s.title, 1500) };
        if (task) { targetType = "task"; targetId = task.id; snapshot = taskSnap(task); payload.status = "BLOCKED"; }
        break;
      default:
        if (!NOTE_TYPES.includes(s.type)) { reject(s, "unknown type"); continue; }
        payload = { note: clip(s.description || s.title, 1500) };
    }
    // not only the model's own labels: any amount or payment/invoice wording in the item or its evidence restricts it
    const moneyText = [s.title, s.description, ...quotes].join(" ");
    const restrictedFinancial = s.type === "FLAG_FINANCIAL_EVENT" || (output.categories.includes("PAYMENT_CLAIM") && s.financialImpact === "YES")
      || new RegExp(MONEY.source, "i").test(moneyText) || /\b(invoices?|invoiced|payments?|paid|refunds?|deposits?|wire transfer|remittance|overdue)\b/i.test(moneyText);
    // commercial commentary is kept only on finance-restricted items
    payload = { ...payload, ...meta, commercialNote: restrictedFinancial ? meta.commercialNote : null };
    const contractual = s.type === "CHANGE_PROJECT_DEADLINE" || s.scopeImpact === "OUT_OF_SCOPE" || (s.type === "FLAG_SCOPE_CHANGE" && s.financialImpact === "YES") || output.categories.includes("CONTRACTUAL") && s.type !== "ADD_PROJECT_NOTE";
    const keyValue = ["dueAt", "dueDate", "status", "assigneeId"].map((k) => String(payload[k] ?? "")).join("|");
    const keyText = ["CREATE_TASK", "CREATE_FOLLOW_UP", ...NOTE_TYPES].includes(s.type) ? squash(String(payload.title ?? s.title)).replace(/[^a-z0-9 ]/g, "").split(" ").filter((w) => w.length > 3).sort().join(" ") : "";
    accepted.push({
      type: s.type, supported: isExecutable(s.type), title: clip(s.title, 160) || s.type, description: clip(s.description, 1500),
      targetType, targetId, payload, currentSnapshot: snapshot, evidence, reasoning: clip(s.reasoning, 600), confidence,
      priority: s.priority, risk: s.risk, restrictedFinancial, contractual,
      dedupeKey: createHash("sha256").update([s.type, targetType, targetId, keyValue, keyText].join("|")).digest("hex"),
    });
  }
  return { accepted, rejected };
}

/* ───────────────────────── persistence ───────────────────────── */

async function persistSuggestions(projectId: string, threadId: string, analysisId: string, model: string, accepted: VerifiedSuggestion[]) {
  const created: { id: string; s: VerifiedSuggestion }[] = [];
  let suppressed = 0;
  for (const s of accepted) {
    // suppression: the same suggestion was already decided or applied recently
    const prior = await pool.query(`SELECT 1 FROM ai_project_suggestion WHERE project_id=$1 AND dedupe_key=$2 AND (status IN ('REJECTED','DISMISSED','APPLIED','APPROVED','EXECUTING') OR (status='SUPERSEDED' AND thread_id=$3)) AND updated_at > now() - interval '30 days' LIMIT 1`, [projectId, s.dedupeKey, threadId]);
    if (prior.rowCount) { suppressed++; continue; }
    const idem = createHash("sha256").update(`${analysisId}|${s.dedupeKey}`).digest("hex");
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO ai_project_suggestion(project_id,analysis_id,thread_id,type,supported,target_type,target_id,title,description,original_payload,current_snapshot,evidence,reasoning,confidence,priority,risk,restricted_financial,contractual,dedupe_key,model,prompt_version,idempotency_key,expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22, now() + ($23 || ' days')::interval)
       ON CONFLICT DO NOTHING RETURNING id`,
      [projectId, analysisId, threadId, s.type, s.supported, s.targetType, s.targetId, s.title, s.description, JSON.stringify(s.payload), s.currentSnapshot ? JSON.stringify(s.currentSnapshot) : null,
        JSON.stringify(s.evidence), s.reasoning, s.confidence.toFixed(3), s.priority, s.risk, s.restrictedFinancial, s.contractual, s.dedupeKey, model, PROMPT_VERSION, idem, String(SUGGESTION_TTL_DAYS)]);
    if (!rows[0]) { suppressed++; continue; }
    created.push({ id: rows[0].id, s });
    // superseding: an older pending suggestion for the same target and field with a different value
    if (s.targetId && ["CHANGE_TASK_DEADLINE", "CHANGE_TASK_STATUS", "ASSIGN_TASK", "UPDATE_MILESTONE", "CHANGE_PROJECT_DEADLINE", "CHANGE_PROJECT_STATUS"].includes(s.type)) {
      await pool.query(`UPDATE ai_project_suggestion SET status='SUPERSEDED', superseded_by=$1, updated_at=now() WHERE project_id=$2 AND type=$3 AND target_id=$4 AND status='PENDING' AND id<>$1`, [rows[0].id, projectId, s.type, s.targetId]);
    }
  }
  return { created, suppressed };
}

async function notifyCreated(projectId: string, created: { id: string; s: VerifiedSuggestion }[]) {
  const href = `/admin/projects/${projectId}?tab=intelligence`;
  for (const { s } of created) {
    const opts = { financeOnly: s.restrictedFinancial, editorsOnly: !s.restrictedFinancial };
    if (s.type === "ADD_BLOCKER") await notifyProjectMembers(projectId, "AI_BLOCKER", `Possible blocker: ${s.title}`, href, opts);
    else if (s.type === "ADD_PROJECT_RISK" && s.risk === "HIGH") await notifyProjectMembers(projectId, "AI_COMPLAINT", `Client concern: ${s.title}`, href, opts);
    else if (s.type === "FLAG_SCOPE_CHANGE") await notifyProjectMembers(projectId, "AI_SCOPE_CHANGE", `Possible scope change: ${s.title}`, href, opts);
    else if (["CHANGE_PROJECT_DEADLINE", "CHANGE_TASK_DEADLINE", "UPDATE_MILESTONE"].includes(s.type) && s.risk !== "LOW") await notifyProjectMembers(projectId, "AI_DEADLINE_RISK", `Date to review: ${s.title}`, href, opts);
    else if (s.priority === "HIGH" || s.priority === "URGENT") await notifyProjectMembers(projectId, "AI_HIGH_PRIORITY", `AI suggestion: ${s.title}`, href, opts);
    else await notifyProjectMembers(projectId, "AI_SUGGESTION", `New AI suggestions to review`, href, opts);
  }
}

export type AnalysisOutcome = { status: "COMPLETED" | "SKIPPED"; reason?: string; analysisId?: string; created?: number; rejected?: Rejection[]; suppressed?: number };

/** Analyses one shared thread for one project. Idempotent per (thread, project, content hash, prompt version). */
export async function analyzeThread(threadId: string, projectId: string): Promise<AnalysisOutcome> {
  const flags = intelligenceFlags();
  if (!flags.claudeEmailProcessing) return { status: "SKIPPED", reason: "email processing disabled" };
  const gate = await pool.query<{ content_hash: string; owner: string; allow_ai: boolean }>(
    `SELECT t.content_hash, c.user_id AS owner, COALESCE(p.allow_ai_processing,false) AS allow_ai FROM email_thread t
     JOIN email_connection c ON c.id=t.connection_id AND c.status='ACTIVE' JOIN app_user_role ur ON ur.user_id=c.user_id AND ur.disabled_at IS NULL LEFT JOIN email_sync_preference p ON p.connection_id=c.id
     JOIN project_email_link l ON l.thread_id=t.id AND l.project_id=$2 AND l.status='CONFIRMED' AND l.shared
     JOIN project pr ON pr.id=l.project_id AND pr.archived=false WHERE t.id=$1`, [threadId, projectId]);
  const g = gate.rows[0];
  if (!g) return { status: "SKIPPED", reason: "thread is not shared with this project" };
  if (!g.allow_ai) return { status: "SKIPPED", reason: "mailbox owner has not allowed AI processing" };
  const done = await pool.query(`SELECT id FROM intelligence_analysis WHERE thread_id=$1 AND project_id=$2 AND content_hash=$3 AND prompt_version=$4 AND status='COMPLETED'`, [threadId, projectId, g.content_hash, PROMPT_VERSION]);
  if (done.rowCount) return { status: "SKIPPED", reason: "unchanged since last analysis", analysisId: String(done.rows[0].id) };

  const provider = await getProvider();
  const { input, refs } = await buildContext(projectId, threadId);
  if (!input.emails.length) return { status: "SKIPPED", reason: "no eligible messages" };
  // one analysis at a time; a row left RUNNING by a crash is free again before the job queue hands its job out (15 minutes)
  const { rows } = await pool.query<{ id: string; result: unknown }>(
    `INSERT INTO intelligence_analysis AS a (thread_id,project_id,content_hash,prompt_version,provider,model,status) VALUES($1,$2,$3,$4,$5,'',  'RUNNING')
     ON CONFLICT (thread_id, COALESCE(project_id,0), content_hash, prompt_version) DO UPDATE SET status='RUNNING', error=NULL, created_at=now()
       WHERE a.status <> 'COMPLETED' AND (a.status <> 'RUNNING' OR a.created_at < now() - interval '14 minutes') RETURNING a.id, a.result`,
    [threadId, projectId, g.content_hash, PROMPT_VERSION, provider.name]);
  if (!rows[0]) throw new AiBusyError("This thread is already being analysed.");
  const analysisId = rows[0].id;
  try {
    const call = (tier: Tier) => meteredCall({ projectId, userId: g.owner, analysisId, provider: provider.name, purpose: `analysis:${tier}` }, provider.size(input, tier), () => provider.analyzeThread(input, tier));
    const twoPass = process.env.ANTHROPIC_REASONING_MODEL !== process.env.ANTHROPIC_FAST_MODEL;
    // an earlier attempt got as far as asking for the second pass: don't pay for the first one again
    const stored = (typeof rows[0].result === "string" ? JSON.parse(rows[0].result) : rows[0].result) as { needsReasoning?: boolean } | null;
    const resume = twoPass && stored?.needsReasoning === true;
    let result = await call(resume ? "reasoning" : "fast");
    const needsReasoning = result.output.relevant && (result.output.escalate || result.output.categories.some((c) => SENSITIVE.includes(c)));
    if (!resume && twoPass && needsReasoning) {
      await pool.query(`UPDATE intelligence_analysis SET result='{"needsReasoning":true}'::jsonb WHERE id=$1`, [analysisId]);
      result = await call("reasoning");
    }
    const out = result.output;
    const { accepted, rejected } = out.relevant && flags.suggestions ? verifySuggestions(out, refs) : { accepted: [], rejected: [] };
    // a thread flagged as an injection attempt only yields display-safe notes, never task/date/status changes
    // either the model or the deterministic parser (instruction-like text; hidden HTML is already stripped) may raise the flag
    const parserFlagged = (await pool.query(`SELECT 1 FROM email_message WHERE thread_id=$1 AND relevance='ELIGIBLE' AND deleted_at IS NULL AND 'POSSIBLE_PROMPT_INJECTION' = ANY(content_flags) LIMIT 1`, [threadId])).rowCount;
    const safe = out.safetyFlags.includes("PROMPT_INJECTION") || parserFlagged ? accepted.filter((s) => !s.supported || ["ADD_PROJECT_NOTE", "ADD_PROJECT_RISK"].includes(s.type)) : accepted;
    const { created, suppressed } = await persistSuggestions(projectId, threadId, analysisId, result.model, safe);
    const tokens = await pool.query<{ i: number; o: number; c: string }>(`SELECT COALESCE(sum(input_tokens),0)::int i, COALESCE(sum(output_tokens),0)::int o, COALESCE(sum(cost_usd_micros),0)::text c FROM ai_usage_record WHERE analysis_id=$1`, [analysisId]);
    await pool.query(`UPDATE intelligence_analysis SET status='COMPLETED', model=$2, classification=$3::jsonb, summary=$4, safety_flags=$5::jsonb, result=$6::jsonb, input_tokens=$7, output_tokens=$8, cost_usd_micros=$9, completed_at=now() WHERE id=$1`,
      [analysisId, result.model, JSON.stringify(out.categories), clip(out.summary, 1000), JSON.stringify(out.safetyFlags), JSON.stringify({ statements: out.statements.slice(0, 30), rejected, relevant: out.relevant }), tokens.rows[0].i, tokens.rows[0].o, tokens.rows[0].c]);
    await notifyCreated(projectId, created);
    return { status: "COMPLETED", analysisId, created: created.length, rejected, suppressed };
  } catch (error) {
    // refused before anything was paid for: not a failed analysis, the job comes back when there is budget
    if (error instanceof BudgetExceededError && (await pool.query(`DELETE FROM intelligence_analysis WHERE id=$1 AND result IS NULL`, [analysisId])).rowCount) throw error;
    await pool.query(`UPDATE intelligence_analysis SET status='FAILED', error=$2 WHERE id=$1`, [analysisId, (error instanceof Error ? error.message : "failed").slice(0, 300)]);
    throw error;
  }
}
