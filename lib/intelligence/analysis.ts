import { createHash } from "node:crypto";
import { pool } from "@/lib/db";
import { PROMPT_VERSION, type AiSuggestion, type ThreadAnalysis } from "@/lib/intelligence/ai/schemas";
import type { AnalysisInput } from "@/lib/intelligence/ai/prompt";
import { AiBusyError, BudgetExceededError, getProvider, meteredCall, type Tier } from "@/lib/intelligence/ai/provider";
import { applyAutomatic } from "@/lib/intelligence/automatic";
import { assemble, buildContext, discussionMessages, MAX_EMAIL_CHARS, type Refs } from "@/lib/intelligence/context";
import { injectionSignals } from "@/lib/intelligence/email-parse";
import { automationOf, commentAllowed, enqueueDiscussion, keepWaiting, markEvents, registerThread, requeue } from "@/lib/intelligence/events";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { isCourtesy, normalise, sameWork, relativeDates, SAME, similarity } from "@/lib/intelligence/messages-text";
import { decideScope, NO_SCOPE, reviewReasons, similarTask, type KnownTask } from "@/lib/intelligence/policy";
import { notifyAdmins, notifyProjectMembers } from "@/lib/intelligence/notify";
import { isExecutable, type Intent, type ReviewReason, type Scope, type SenderCategory, type SourceType, type SuggestionType } from "@/lib/intelligence/types";
import { mentionsDate } from "@/lib/planning/dates";
import { nextStatuses, SUGGESTED_STATUSES } from "@/lib/project-lifecycle";
import { lockProject, transaction } from "@/lib/project-writes";

export { buildContext, MAX_EMAIL_CHARS, MAX_EMAILS_PER_ANALYSIS, type Refs } from "@/lib/intelligence/context";

/**
 * Messages → (authorised, minimal) context → Claude → verified suggestions → policy. The AI never changes a project: its
 * answer is checked here, stored as suggestions, and only those the policy lets through are applied (automatic.ts).
 */
const SUGGESTION_TTL_DAYS = Number(process.env.INTELLIGENCE_SUGGESTION_TTL_DAYS) || 30;
const SENSITIVE = ["CONTRACTUAL", "FINANCIAL", "PAYMENT_CLAIM", "SCOPE_CHANGE", "COMPLAINT"];

/* ───────────────────────── verification ───────────────────────── */

export type VerifiedSuggestion = {
  type: SuggestionType; supported: boolean; title: string; description: string;
  targetType: "task" | "milestone" | "project" | null; targetId: string | null;
  payload: Record<string, unknown>; currentSnapshot: Record<string, unknown> | null;
  evidence: { emailRef: string; messageId: string; quote: string }[];
  reasoning: string; confidence: number; priority: string; risk: string;
  restrictedFinancial: boolean; contractual: boolean; dedupeKey: string;
  intent: Intent; scope: Scope; noPlan: boolean; clear: boolean; conflicting: boolean; similar: KnownTask | null; claimedDuplicate: boolean; corroborated: boolean; /** a message it comes from talks about money, quoted or not */ moneyNearby: boolean;
  /** the message it starts from; sender and time are the strictest of all the messages it quotes */
  source: { eventId: string | null; type: SourceType; sender: SenderCategory; sentAt: string | null };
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

const MONEY_WORDS = /\b(invoices?|invoiced|payments?|paid|refunds?|deposits?|wire transfer|remittance|overdue)\b/i;
const MONEY_WORDS_AR = /فاتور|دفع(?:ه|ة|نا|ت)|تحويل بنكي|حوال[هة]|مبلغ|جنيه|ريال|درهم|دولار/;
/** Any amount, or the wording of payments and invoices. Building a payment page is work, not a payment. */
export function aboutMoney(text: string) {
  const t = text.replace(/\b(?:online )?payments? (?:gateways?|integrations?|pages?|methods?|providers?|buttons?|options?)\b/gi, " ");
  return new RegExp(MONEY.source, "i").test(t) || MONEY_WORDS.test(t) || MONEY_WORDS_AR.test(t);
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
/** Text that keeps its line breaks. */
const para = (s: string | null | undefined, n: number) => (s ?? "").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
const clip = (s: string | null | undefined, n: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function verifySuggestions(output: ThreadAnalysis, refs: Refs): { accepted: VerifiedSuggestion[]; rejected: Rejection[] } {
  const accepted: VerifiedSuggestion[] = [], rejected: Rejection[] = [];
  const tasks: KnownTask[] = [...refs.tasks.values()], plan = refs.scope ?? NO_SCOPE, marked = [...refs.emails.values()].some((e) => e.eventId);
  const reject = (s: AiSuggestion, reason: string) => rejected.push({ type: s.type, title: clip(s.title, 120), reason });
  for (const given of output.suggestions.slice(0, 20)) {
    const s = { ...given };
    // 1. evidence: verbatim quotes from emails that were actually in the input
    const evidence = s.evidence.flatMap((e) => {
      const email = refs.emails.get(e.messageRef);
      const quote = clip(e.quote, 300);
      return email && quote.length >= 3 && squash(email.text).includes(squash(quote)) ? [{ emailRef: e.messageRef, messageId: email.id, quote }] : [];
    });
    if (!evidence.length) { reject(s, "no verifiable evidence quote"); continue; }
    // 1b. something new must be said: what earlier analyses read is only context
    const origin = refs.emails.get((evidence.find((e) => refs.emails.get(e.emailRef)!.eventId) ?? evidence[0]).emailRef)!;
    if (marked && !origin.eventId) { reject(s, "only repeats messages that were handled before"); continue; }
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
    if (s.proposedDate && (!date || !(dateEvidenced(date, quotes) || mentionsDate(quotes.join(" "), date) || evidence.some((e) => relativeDates(e.quote, refs.emails.get(e.emailRef)!.sentAt ?? null).includes(date))))) { reject(s, "date not present in evidence"); continue; }
    if (!amountsEvidenced([s.title, s.description, s.proposedTitle ?? "", s.proposedDescription ?? "", ...s.acceptanceCriteria, s.commercialNote ?? ""], quotes)) { reject(s, "amount not present in evidence"); continue; }
    const confidence = Math.max(0, Math.min(1, Number.isFinite(s.confidence) ? s.confidence : 0));
    if (confidence < 0.3) { reject(s, "confidence too low"); continue; }

    // 4. scope and existing work, decided from the approved plan and the task list
    const said = [s.title, s.proposedTitle ?? "", ...quotes].join(" ");
    const named = s.similarTaskRef ? refs.tasks.get(s.similarTaskRef) : null;
    const { scope, basis, noPlan } = decideScope({ impact: s.scopeImpact, refs: s.scopeRefs, text: said, said: quotes.join(" "), onExistingItem: s.type === "LINK_TO_TASK" && Boolean(task), newWork: !["BUG_REPORT", "PERFORMANCE_ISSUE", "CLIENT_CONCERN"].includes(s.intent) }, plan);
    let similar: KnownTask | null = null;
    if (s.type === "LINK_TO_TASK" && task?.status === "DONE") {
      // finished work is never reopened by itself
      s.type = "CHANGE_TASK_STATUS"; s.proposedStatus = "TODO"; s.title = `Reported again: ${task.title}`; similar = task;
    } else if (s.type === "CREATE_TASK") {
      // asked for, but not agreed: it stays off the task board, and out of the progress, until somebody decides
      if (!noPlan && (scope === "OUT_OF_SCOPE" || scope === "POTENTIAL_SCOPE_CHANGE")) s.type = "FLAG_SCOPE_CHANGE";
      else similar = (named && s.match !== "NONE" ? named : null) ?? similarTask(s.proposedTitle || s.title, tasks)?.task ?? null;
    }

    const meta = { ...(basis ? { scopeBasis: clip(basis, 240) } : {}), dateIsCommitment: Boolean(date && s.dateIsCommitment), scopeImpact: s.scopeImpact, financialImpact: s.financialImpact, commercialNote: clip(s.commercialNote, 300) || null, contradictions: s.contradictions.slice(0, 5).map((c) => clip(c, 200)) };
    let targetType: VerifiedSuggestion["targetType"] = null, targetId: string | null = null, snapshot: Record<string, unknown> | null = null;
    let payload: Record<string, unknown> = {};
    const taskSnap = (t: NonNullable<typeof task>) => ({ title: t.title, description: t.description, status: t.status, due_at: t.due_at, assignee_id: t.assignee_id, updated_at: t.updated_at });
    const needTask = () => { if (!task) { reject(s, "needs an existing task"); return false; } targetType = "task"; targetId = task.id; snapshot = taskSnap(task); return true; };
    switch (s.type) {
      case "CREATE_TASK": case "CREATE_FOLLOW_UP": {
        const title = clip(s.proposedTitle || s.title, 160);
        if (!title) { reject(s, "missing task title"); continue; }
        if (s.type === "CREATE_TASK") {
          const concern = ["CLIENT_CONCERN", "PERFORMANCE_ISSUE"].includes(s.intent) && !/^(investigate|check|reproduce|review)\b/i.test(title);
          const criteria = s.acceptanceCriteria.map((c) => clip(c, 200)).filter(Boolean).slice(0, 6);
          const wished = date ? `The client mentioned ${date}. This date is not agreed.` : "";
          payload = {
            title: (concern ? `Investigate: ${title}` : title).slice(0, 160),
            description: [para(s.proposedDescription || s.description, 2000), wished, criteria.length ? `Acceptance criteria:\n${criteria.map((c) => `- ${c}`).join("\n")}` : ""].filter(Boolean).join("\n\n").slice(0, 3000),
            dueAt: date, assigneeId: assignee?.id ?? null, milestoneId: milestone?.id ?? null, priority: s.priority === "URGENT" ? "HIGH" : s.priority, weight: weightOf(s.weight),
          };
          break;
        }
        payload = { title: s.type === "CREATE_FOLLOW_UP" && !/^follow up/i.test(title) ? `Follow up: ${title}`.slice(0, 160) : title, description: clip(s.proposedDescription || s.description, 3000), dueAt: date, assigneeId: assignee?.id ?? null, milestoneId: milestone?.id ?? null };
        break;
      }
      case "LINK_TO_TASK":
        if (!needTask()) continue;
        payload = { note: clip(s.description || s.title, 500) };
        break;
      case "REVIEW_TASK":
        if (!needTask()) continue;
        payload = { note: clip(s.description || s.title, 1500) };
        break;
      case "FLAG_SCOPE_CHANGE":
        // enough to create the task later, if it is approved as extra work
        payload = { note: clip(s.description || s.title, 1500), title: clip(s.proposedTitle || s.title, 160), taskDescription: para(s.proposedDescription, 2000), weight: weightOf(s.weight), addTask: "NO" };
        break;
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
    // not only the model's own labels: any amount or payment/invoice wording in the item, in all it would write, or in its evidence restricts it
    const restrictedFinancial = s.type === "FLAG_FINANCIAL_EVENT" || (output.categories.includes("PAYMENT_CLAIM") && s.financialImpact === "YES")
      || aboutMoney([s.title, s.description, s.proposedTitle ?? "", s.proposedDescription ?? "", ...s.acceptanceCriteria, ...quotes].join(" "));
    // commercial commentary is kept only on finance-restricted items
    payload = { ...payload, ...meta, commercialNote: restrictedFinancial ? meta.commercialNote : null };
    const contractual = scope === "OUT_OF_SCOPE" || s.type === "CHANGE_PROJECT_DEADLINE" || s.scopeImpact === "OUT_OF_SCOPE" || (s.type === "FLAG_SCOPE_CHANGE" && s.financialImpact === "YES") || output.categories.includes("CONTRACTUAL") && s.type !== "ADD_PROJECT_NOTE";
    const keyValue = ["dueAt", "dueDate", "status", "assigneeId"].map((k) => String(payload[k] ?? "")).join("|") + (s.type === "LINK_TO_TASK" || s.type === "REVIEW_TASK" ? origin.id : "");
    const keyText = ["CREATE_TASK", "CREATE_FOLLOW_UP", ...NOTE_TYPES].includes(s.type) ? squash(normalise(String(payload.title ?? s.title))).split(" ").filter((w) => w.length > 3).sort().join(" ") : "";
    const quoted = evidence.map((e) => refs.emails.get(e.emailRef)!), senders = quoted.map((m) => m.sender ?? "OTHER"), times = quoted.map((m) => (m.sentAt ? Date.parse(m.sentAt) : NaN));
    accepted.push({
      type: s.type, supported: isExecutable(s.type), title: clip(s.title, 160) || s.type, description: clip(s.description, 1500),
      targetType, targetId, payload, currentSnapshot: snapshot, evidence, reasoning: clip(s.reasoning, 600), confidence,
      priority: s.priority, risk: s.risk, restrictedFinancial, contractual,
      dedupeKey: createHash("sha256").update([s.type, targetType, targetId, keyValue, keyText].join("|")).digest("hex"),
      intent: s.intent, scope, noPlan, clear: s.clear, conflicting: s.contradictions.length > 0, similar, claimedDuplicate: s.match !== "NONE", moneyNearby: quoted.some((m) => aboutMoney(m.text)), corroborated: Boolean(task) && sameWork(task!.title, quotes.join(" ")),
      source: { eventId: origin.eventId ?? null, type: origin.source ?? "EMAIL", sender: senders.includes("OTHER") ? "OTHER" : senders.includes("TEAM") ? "TEAM" : "CLIENT", sentAt: times.some(Number.isNaN) ? null : new Date(Math.min(...times)).toISOString() },
    });
  }
  return { accepted, rejected };
}

/** Task weights as plans use them; anything else the model writes becomes the nearest of these, or the standard 3. */
function weightOf(w: number | null) { return w === null || !Number.isFinite(w) ? 3 : [1, 2, 3, 5, 8, 13].reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a)); }

const READ = {
  INSTRUCTIONS: { title: "Read this message yourself: it contains instructions aimed at the AI", text: "The AI's own suggestions from it were left out. Check whether it also holds a real request.", note: "A message contained instructions aimed at the AI. It was not acted on." },
  TOO_LONG: { title: "Read the rest of this message yourself: it is too long for the AI", text: `The AI read only the first ${MAX_EMAIL_CHARS} characters.`, note: "A long message was read by the AI only in part." },
  FAILED: { title: "Read this message yourself: the AI could not read it", text: "It failed several times, so nothing was suggested from it.", note: "A message could not be read by the AI." },
};
/** What the AI did not deal with is never dropped in silence: a fixed item asks a person to read the message. */
function readItYourself(refs: Refs, why: keyof typeof READ, eventIds: string[]): VerifiedSuggestion[] {
  return [...refs.emails].filter(([, e]) => e.eventId && eventIds.includes(e.eventId)).map(([ref, e]) => ({
    type: "ADD_PROJECT_RISK", supported: true, targetType: null, targetId: null, title: READ[why].title, description: READ[why].text,
    payload: { title: READ[why].title, note: READ[why].note }, currentSnapshot: null, evidence: [{ emailRef: ref, messageId: e.id, quote: clip(e.text, 300) }], reasoning: "Fixed rule, not an AI suggestion.", confidence: 1,
    priority: "HIGH", risk: "MEDIUM", restrictedFinancial: aboutMoney(e.text), contractual: false, dedupeKey: createHash("sha256").update(`read|${why}|${e.id}`).digest("hex"),
    intent: "RISK", scope: "UNCERTAIN", noPlan: false, clear: false, conflicting: false, similar: null, claimedDuplicate: false, moneyNearby: false, corroborated: false, source: { eventId: e.eventId ?? null, type: e.source ?? "EMAIL", sender: e.sender ?? "OTHER", sentAt: e.sentAt ?? null },
  }));
}

/* ───────────────────────── persistence ───────────────────────── */

type Db = Pick<typeof pool, "query">;
type Origin = { projectId: string; threadId: string | null; /** the conversation is filed under more than one project */ severalProjects: boolean; suspicious: boolean };

/** Stores verified suggestions with the policy's verdict, inside the transaction that completes the analysis. */
async function persistSuggestions(db: Db, origin: Origin, analysisId: string, model: string, accepted: VerifiedSuggestion[]) {
  const { projectId, threadId } = origin;
  const created: { id: string; s: VerifiedSuggestion; automatic: boolean }[] = [];
  let suppressed = 0;
  const [automation, project, today, waiting] = [await automationOf(projectId, db), await db.query<{ status: string }>(`SELECT status FROM project WHERE id=$1`, [projectId]),
    await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_project_suggestion WHERE project_id=$1 AND type='CREATE_TASK' AND automatic='APPLIED' AND executed_at > now() - interval '1 day'`, [projectId]),
    await db.query<{ id: string; title: string }>(`SELECT id, COALESCE(original_payload->>'title', title) AS title FROM ai_project_suggestion WHERE project_id=$1 AND status='PENDING' AND type IN ('CREATE_TASK','FLAG_SCOPE_CHANGE') AND NOT restricted_financial ORDER BY id DESC LIMIT 100`, [projectId])];
  for (const s of accepted) {
    // the same request again, while the first one still waits: it becomes more evidence for that one
    const same = ["CREATE_TASK", "FLAG_SCOPE_CHANGE"].includes(s.type) && !s.restrictedFinancial ? waiting.rows.find((w) => similarity(w.title, String(s.payload.title)) >= SAME) : null;
    if (same && (await db.query(`UPDATE ai_project_suggestion SET evidence=(SELECT jsonb_agg(x) FROM (SELECT x FROM jsonb_array_elements(evidence || $2::jsonb) x LIMIT 10) l), updated_at=now() WHERE id=$1 AND status='PENDING'`, [same.id, JSON.stringify(s.evidence)])).rowCount) { suppressed++; continue; }
    // suppression: the same suggestion was already decided or applied recently
    const prior = await db.query<{ status: string }>(`SELECT status FROM ai_project_suggestion WHERE project_id=$1 AND dedupe_key=$2 AND (status IN ('REJECTED','DISMISSED','APPLIED','APPROVED','EXECUTING') OR (status='SUPERSEDED' AND thread_id=$3)) AND updated_at > now() - interval '30 days' ORDER BY (status='APPLIED'), id DESC LIMIT 1`, [projectId, s.dedupeKey, threadId]);
    // a client who writes the same thing again after it was done means something: it broke again, it is still missing, or it was taken back
    const again = prior.rows[0]?.status === "APPLIED" && s.source.eventId !== null && ["CREATE_TASK", "CHANGE_TASK_STATUS"].includes(s.type);
    if (prior.rowCount && !again) { suppressed++; continue; }
    const reasons: ReviewReason[] = reviewReasons({
      type: s.type, intent: s.intent, scope: s.scope, noPlan: s.noPlan, confidence: s.confidence, clear: s.clear, sender: s.source.sender, money: s.restrictedFinancial || s.moneyNearby, contractual: s.contractual,
      conflicting: s.conflicting, suspicious: origin.suspicious, similar: s.similar, claimedDuplicate: s.claimedDuplicate, takenBack: again && !s.similar, corroborated: s.corroborated,
      context: { mode: automation.mode, autoAllowed: intelligenceFlags().autoTasks, projectStatus: project.rows[0]?.status ?? "", severalProjects: origin.severalProjects, autoToday: today.rows[0].n,
        sentAfterActivation: Boolean(automation.autoSince && s.source.sentAt && Date.parse(s.source.sentAt) >= new Date(automation.autoSince).getTime()) },
    });
    const automatic = !reasons.length;
    const idem = createHash("sha256").update(`${analysisId}|${s.dedupeKey}`).digest("hex");
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO ai_project_suggestion(project_id,analysis_id,thread_id,type,supported,target_type,target_id,title,description,original_payload,current_snapshot,evidence,reasoning,confidence,priority,risk,restricted_financial,contractual,dedupe_key,model,prompt_version,idempotency_key,expires_at,
         event_id,source_type,intent,scope,similar_task_id,review_reasons,automatic)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22, now() + ($23 || ' days')::interval,$24,$25,$26,$27,$28,$29,$30)
       ON CONFLICT DO NOTHING RETURNING id`,
      [projectId, analysisId, threadId, s.type, s.supported, s.targetType, s.targetId, s.title, s.description, JSON.stringify(s.payload), s.currentSnapshot ? JSON.stringify(s.currentSnapshot) : null,
        JSON.stringify(s.evidence), s.reasoning, s.confidence.toFixed(3), s.priority, s.risk, s.restrictedFinancial, s.contractual, s.dedupeKey, model, PROMPT_VERSION, idem, String(SUGGESTION_TTL_DAYS),
        s.source.eventId, s.source.type, s.intent, s.scope, s.similar?.id ?? null, reasons, automatic ? "READY" : null]);
    if (!rows[0]) { suppressed++; continue; }
    created.push({ id: rows[0].id, s, automatic });
    if (["CREATE_TASK", "FLAG_SCOPE_CHANGE"].includes(s.type) && !s.restrictedFinancial) waiting.rows.push({ id: rows[0].id, title: String(s.payload.title) });
    // superseding: an older pending suggestion for the same target and field with a different value
    if (s.targetId && ["CHANGE_TASK_DEADLINE", "CHANGE_TASK_STATUS", "ASSIGN_TASK", "UPDATE_MILESTONE", "CHANGE_PROJECT_DEADLINE", "CHANGE_PROJECT_STATUS"].includes(s.type)) {
      await db.query(`UPDATE ai_project_suggestion SET status='SUPERSEDED', superseded_by=$1, updated_at=now() WHERE project_id=$2 AND type=$3 AND target_id=$4 AND status='PENDING' AND id<>$1`, [rows[0].id, projectId, s.type, s.targetId]);
    }
  }
  return { created, suppressed };
}

async function notifyCreated(projectId: string, created: { id: string; s: VerifiedSuggestion }[]) {
  const href = `/admin/projects/${projectId}?tab=intelligence`;
  for (const { s } of created) {
    const opts = { financeOnly: s.restrictedFinancial, editorsOnly: !s.restrictedFinancial };
    // the title carries no wording or amount of the message: those are for people with finance access only
    if (s.type === "FLAG_FINANCIAL_EVENT") {
      const title = "A message mentions a payment: check it against the records", told = await notifyProjectMembers(projectId, "AI_HIGH_PRIORITY", title, href, opts);
      if (!told) await notifyAdmins(projectId, "AI_HIGH_PRIORITY", title, href); // nobody on the team handles its money
      continue;
    }
    if (s.type === "ADD_BLOCKER") await notifyProjectMembers(projectId, "AI_BLOCKER", `Possible blocker: ${s.title}`, href, opts);
    else if (s.type === "ADD_PROJECT_RISK" && s.risk === "HIGH") await notifyProjectMembers(projectId, "AI_COMPLAINT", `Client concern: ${s.title}`, href, opts);
    else if (s.type === "FLAG_SCOPE_CHANGE") await notifyProjectMembers(projectId, "AI_SCOPE_CHANGE", `Possible scope change: ${s.title}`, href, opts);
    else if (["CHANGE_PROJECT_DEADLINE", "CHANGE_TASK_DEADLINE", "UPDATE_MILESTONE"].includes(s.type) && s.risk !== "LOW") await notifyProjectMembers(projectId, "AI_DEADLINE_RISK", `Date to review: ${s.title}`, href, opts);
    else if (s.priority === "HIGH" || s.priority === "URGENT") await notifyProjectMembers(projectId, "AI_HIGH_PRIORITY", `AI suggestion: ${s.title}`, href, opts);
    else await notifyProjectMembers(projectId, "AI_SUGGESTION", `New AI suggestions to review`, href, opts);
  }
}

export type AnalysisOutcome = { status: "COMPLETED" | "SKIPPED"; reason?: string; analysisId?: string; created?: number; rejected?: Rejection[]; suppressed?: number; /** tasks created or linked without a person */ automatic?: number };

type Source = Origin & { /** new messages that try to instruct the AI: nothing they ask for is used */ held: string[]; /** who agreed to the AI reading this, for the usage record */ userId: string | null; contentHash: string; eventIds: string[] };

/** The shared second half for every channel: claim, call, verify, store in one transaction, then apply what the policy allows. */
async function run(source: Source, input: AnalysisInput, refs: Refs): Promise<AnalysisOutcome> {
  const { projectId, threadId, contentHash, eventIds } = source, flags = intelligenceFlags(), provider = await getProvider();
  // one analysis of a conversation at a time, also when another message arrived in the meantime: both would read the first one as new
  const busy = await pool.query(`SELECT 1 FROM intelligence_analysis WHERE project_id=$1 AND thread_id IS NOT DISTINCT FROM $2::bigint AND status='RUNNING' AND content_hash<>$3 AND created_at > now() - interval '14 minutes' LIMIT 1`, [projectId, threadId, contentHash]);
  if (busy.rowCount) throw new AiBusyError("This conversation is already being analysed.");
  // a row left RUNNING by a crash is free again before the job queue hands its job out (15 minutes)
  const { rows } = await pool.query<{ id: string; result: unknown }>(
    `INSERT INTO intelligence_analysis AS a (thread_id,project_id,content_hash,prompt_version,provider,model,status) VALUES($1,$2,$3,$4,$5,'',  'RUNNING')
     ON CONFLICT ${threadId ? "(thread_id, COALESCE(project_id,0), content_hash, prompt_version)" : "(project_id, content_hash, prompt_version) WHERE thread_id IS NULL"} DO UPDATE SET status='RUNNING', error=NULL, created_at=now()
       WHERE a.status <> 'COMPLETED' AND (a.status <> 'RUNNING' OR a.created_at < now() - interval '14 minutes') RETURNING a.id, a.result`,
    [threadId, projectId, contentHash, PROMPT_VERSION, provider.name]);
  if (!rows[0]) throw new AiBusyError("This conversation is already being analysed.");
  const analysisId = rows[0].id;
  let done: { created: { id: string; s: VerifiedSuggestion; automatic: boolean }[]; suppressed: number; rejected: Rejection[] };
  try {
    const call = (tier: Tier) => meteredCall({ projectId, userId: source.userId, analysisId, provider: provider.name, purpose: `analysis:${tier}` }, provider.size(input, tier), () => provider.analyzeThread(input, tier));
    const twoPass = process.env.ANTHROPIC_REASONING_MODEL !== process.env.ANTHROPIC_FAST_MODEL;
    // an earlier attempt got as far as asking for the second pass: don't pay for the first one again
    const stored = (typeof rows[0].result === "string" ? JSON.parse(rows[0].result) : rows[0].result) as { needsReasoning?: boolean } | null;
    const resume = twoPass && stored?.needsReasoning === true;
    let result = await call(resume ? "reasoning" : "fast");
    const doubtful = (i: AiSuggestion) => i.match === "POSSIBLE" || i.contradictions.length > 0;
    const needsReasoning = result.output.relevant && (result.output.escalate || result.output.categories.some((c) => SENSITIVE.includes(c)) || result.output.suggestions.some(doubtful));
    if (!resume && twoPass && needsReasoning) {
      await pool.query(`UPDATE intelligence_analysis SET result='{"needsReasoning":true}'::jsonb WHERE id=$1`, [analysisId]);
      result = await call("reasoning");
    }
    const out = result.output;
    const { accepted, rejected } = out.relevant && flags.suggestions ? verifySuggestions(out, refs) : { accepted: [], rejected: [] };
    // with an injection attempt anywhere in the conversation nothing happens by itself, and what the attempt itself asks for is left out
    const suspicious = source.suspicious || out.safetyFlags.some((f) => f !== "SENSITIVE_PERSONAL_DATA");
    // the model saw one that the fixed patterns did not: it can't be said where, so every new message is held back
    const held = out.safetyFlags.includes("PROMPT_INJECTION") && !source.suspicious ? eventIds : source.held;
    const heldIds = new Set([...refs.emails.values()].filter((e) => e.eventId && held.includes(e.eventId)).map((e) => e.id));
    const safe = accepted.filter((s) => !s.supported || ["ADD_PROJECT_NOTE", "ADD_PROJECT_RISK"].includes(s.type) || !s.evidence.some((e) => heldIds.has(e.messageId)));
    // the request in it may be real: say that something was held back instead of losing it
    if (flags.suggestions) safe.push(...readItYourself(refs, "INSTRUCTIONS", held), ...readItYourself(refs, "TOO_LONG", [...refs.emails.values()].flatMap((e) => (e.eventId && !held.includes(e.eventId) && e.text.length > MAX_EMAIL_CHARS ? [e.eventId] : []))));
    const tokens = await pool.query<{ i: number; o: number; c: string }>(`SELECT COALESCE(sum(input_tokens),0)::int i, COALESCE(sum(output_tokens),0)::int o, COALESCE(sum(cost_usd_micros),0)::text c FROM ai_usage_record WHERE analysis_id=$1`, [analysisId]);
    // suggestions, handled messages and the finished analysis are one step: a crash leaves all of it or none
    const kept = await transaction(async (db) => {
      // the project first, as everywhere; then only messages nobody else dealt with during the AI call still count
      await lockProject(db, projectId);
      const open = new Set((await db.query<{ id: string }>(`SELECT id FROM communication_event WHERE id=ANY($1::bigint[]) AND state='NEW' ORDER BY id FOR UPDATE`, [eventIds])).rows.map((r) => String(r.id)));
      const stored = await persistSuggestions(db, { ...source, suspicious }, analysisId, result.model, safe.filter((s) => !s.source.eventId || open.has(s.source.eventId)));
      await markEvents(eventIds, "DONE", null, analysisId, db);
      await db.query(`UPDATE intelligence_analysis SET status='COMPLETED', model=$2, classification=$3::jsonb, summary=$4, safety_flags=$5::jsonb, result=$6::jsonb, input_tokens=$7, output_tokens=$8, cost_usd_micros=$9, completed_at=now() WHERE id=$1`,
        [analysisId, result.model, JSON.stringify(out.categories), clip(out.summary, 1000), JSON.stringify(out.safetyFlags), JSON.stringify({ statements: out.statements.slice(0, 30), rejected, relevant: out.relevant }), tokens.rows[0].i, tokens.rows[0].o, tokens.rows[0].c]);
      return stored;
    });
    done = { ...kept, rejected };
  } catch (error) {
    const hopeless = await keepWaiting(eventIds, error instanceof BudgetExceededError ? "BUDGET" : error instanceof AiBusyError ? null : "AI_ERROR").catch(() => []);
    // refused before anything was paid for: not a failed analysis, the job comes back when there is budget
    if (error instanceof BudgetExceededError && (await pool.query(`DELETE FROM intelligence_analysis WHERE id=$1 AND result IS NULL AND status='RUNNING'`, [analysisId])).rowCount) throw error;
    await pool.query(`UPDATE intelligence_analysis SET status='FAILED', error=$2 WHERE id=$1 AND status='RUNNING'`, [analysisId, (error instanceof Error ? error.message : "failed").slice(0, 300)]);
    if (hopeless.length) {
      const items = await transaction(async (db) => {
        await lockProject(db, projectId);
        const kept = await persistSuggestions(db, source, analysisId, "", readItYourself(refs, "FAILED", hopeless));
        await markEvents(hopeless, "SKIPPED", "AI_FAILED", null, db);
        return kept.created;
      });
      await notifyCreated(projectId, items);
    }
    throw error;
  }
  // the answer is stored; if this part fails the job runs again and only does this part
  const { applied } = await applyAutomatic(projectId);
  await notifyCreated(projectId, done.created.filter((c) => !applied.includes(String(c.id))));
  return { status: "COMPLETED", analysisId, created: done.created.length, rejected: done.rejected, suppressed: done.suppressed, automatic: applied.length };
}

/** Analyses the new messages of one shared thread for one project. Idempotent per (thread, project, content hash, prompt version). */
export async function analyzeThread(threadId: string, projectId: string): Promise<AnalysisOutcome> {
  if (!intelligenceFlags().claudeEmailProcessing) return { status: "SKIPPED", reason: "email processing disabled" };
  const gate = await pool.query<{ content_hash: string; owner: string; allow_ai: boolean; connection_id: string }>(
    `SELECT t.content_hash, t.connection_id, c.user_id AS owner, COALESCE(p.allow_ai_processing,false) AS allow_ai FROM email_thread t
     JOIN email_connection c ON c.id=t.connection_id AND c.status='ACTIVE' JOIN app_user_role ur ON ur.user_id=c.user_id AND ur.disabled_at IS NULL LEFT JOIN email_sync_preference p ON p.connection_id=c.id
     JOIN project_email_link l ON l.thread_id=t.id AND l.project_id=$2 AND l.status='CONFIRMED' AND l.shared
     JOIN project pr ON pr.id=l.project_id AND pr.archived=false WHERE t.id=$1`, [threadId, projectId]);
  const g = gate.rows[0];
  if (!g) return { status: "SKIPPED", reason: "thread is not shared with this project" };
  if (!g.allow_ai) return { status: "SKIPPED", reason: "mailbox owner has not allowed AI processing" };
  if ((await automationOf(projectId)).mode === "DISABLED") {
    // what is written while it is off is not read later either
    await registerThread(threadId, projectId);
    await pool.query(`UPDATE communication_event SET state='SKIPPED', reason='SWITCHED_OFF', processed_at=now() WHERE thread_id=$1 AND project_id=$2 AND state='NEW'`, [threadId, projectId]);
    return { status: "SKIPPED", reason: "AI is switched off for this project" };
  }
  const done = await pool.query(`SELECT id FROM intelligence_analysis WHERE thread_id=$1 AND project_id=$2 AND content_hash=$3 AND prompt_version=$4 AND status='COMPLETED'`, [threadId, projectId, g.content_hash, PROMPT_VERSION]);
  const waiting = async () => (await pool.query(`SELECT 1 FROM communication_event WHERE thread_id=$1 AND project_id=$2 AND state='NEW' LIMIT 1`, [threadId, projectId])).rowCount;
  if (done.rowCount && !(await waiting())) {
    // a worker that stopped between storing and applying is finished here
    await applyAutomatic(projectId);
    return { status: "SKIPPED", reason: "unchanged since last analysis", analysisId: String(done.rows[0].id) };
  }
  await registerThread(threadId, projectId);
  const { input, refs } = await buildContext(projectId, threadId);
  if (!input.emails.length) return { status: "SKIPPED", reason: "no eligible messages" };
  const fresh = [...refs.emails.values()].filter((e) => e.eventId), ids = fresh.map((e) => e.eventId!);
  if (!fresh.length) return { status: "SKIPPED", reason: "no new messages" };
  // more new messages than one analysis reads: the oldest go first, and another job takes the next ones
  const more = async () => { if (await waiting()) await requeue({ project_id: projectId, thread_id: threadId, connection_id: g.connection_id }, `more:${ids.at(-1)}`); };
  if (fresh.every((e) => isCourtesy(e.text))) { await markEvents(ids, "SKIPPED", "COURTESY"); await more(); return { status: "SKIPPED", reason: "nothing to analyse" }; }
  const marked = await pool.query<{ id: string }>(`SELECT id FROM email_message WHERE thread_id=$1 AND relevance='ELIGIBLE' AND deleted_at IS NULL AND 'POSSIBLE_PROMPT_INJECTION' = ANY(content_flags)`, [threadId]);
  const flagged = new Set(marked.rows.map((r) => String(r.id)));
  const links = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM project_email_link WHERE thread_id=$1 AND status='CONFIRMED'`, [threadId]);
  // the next part of a thread that did not fit is an analysis of its own
  const contentHash = done.rowCount ? createHash("sha256").update(`${g.content_hash}|${ids.join("|")}`).digest("hex") : g.content_hash;
  const result = await run({ projectId, threadId, severalProjects: links.rows[0].n > 1, suspicious: flagged.size > 0, held: fresh.filter((e) => flagged.has(e.id) || injectionSignals(e.text).length).map((e) => e.eventId!), userId: g.owner, contentHash, eventIds: ids }, input, refs);
  await more();
  return result;
}

/** Analyses the waiting portal messages, team comments and website messages of one project, together. */
export async function analyzeDiscussion(projectId: string): Promise<AnalysisOutcome> {
  const flags = intelligenceFlags();
  if (!flags.claude || !flags.suggestions) return { status: "SKIPPED", reason: "AI suggestions are disabled" };
  const automation = await automationOf(projectId);
  if (automation.mode === "DISABLED") return { status: "SKIPPED", reason: "AI is switched off for this project" };
  await applyAutomatic(projectId);
  // deleted since, or no longer allowed to be read
  await pool.query(`UPDATE communication_event e SET state='SKIPPED', reason='NOT_ALLOWED', processed_at=now() WHERE e.project_id=$1 AND e.state='NEW' AND e.comment_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM project_comment c JOIN project_automation pa ON pa.project_id=c.project_id WHERE c.id=e.comment_id AND ${commentAllowed})`, [projectId]);
  const found = await pool.query<{ id: string; digest: string; attempts: number }>(`SELECT e.id, e.digest, e.attempts FROM communication_event e JOIN project p ON p.id=e.project_id AND p.archived=false WHERE e.project_id=$1 AND e.state='NEW' AND e.thread_id IS NULL ORDER BY e.attempts, e.id LIMIT 16`, [projectId]);
  // messages that failed before are read one by one, after the others, so that one the AI can't read holds up nobody else
  const rows = found.rows[0]?.attempts ? found.rows.slice(0, 1) : found.rows.filter((r) => !r.attempts).slice(0, 15);
  const more = async () => { if (found.rowCount! > rows.length) await enqueueDiscussion(projectId, `more:${rows.map((r) => `${r.id}.${r.attempts}`).join("-")}`.slice(0, 150), 0); };
  if (!rows.length) return { status: "SKIPPED", reason: "no new messages" };
  const ids = rows.map((r) => String(r.id)), messages = await discussionMessages(projectId, ids, automation.team);
  const fresh = messages.filter((m) => m.eventId);
  if (fresh.every((m) => isCourtesy(m.text))) { await markEvents(ids, "SKIPPED", "COURTESY"); await more(); return { status: "SKIPPED", reason: "nothing to analyse" }; }
  const { input, refs } = await assemble(projectId, messages);
  const held = fresh.filter((m) => injectionSignals(m.text).length).map((m) => m.eventId!);
  const contentHash = createHash("sha256").update(rows.map((r) => `${r.id}:${r.digest}`).join("|")).digest("hex");
  const result = await run({ projectId, threadId: null, severalProjects: false, suspicious: held.length > 0, held, userId: null, contentHash, eventIds: ids }, input, refs);
  await more();
  return result;
}
