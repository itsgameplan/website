import type { AnalysisInput, ContextEmail } from "@/lib/intelligence/ai/prompt";
import type { AiSuggestion, ThreadAnalysis } from "@/lib/intelligence/ai/schemas";
import type { IntelligenceProvider, ProviderResult, Tier } from "@/lib/intelligence/ai/provider";
import type { EmailCategory } from "@/lib/intelligence/types";

/**
 * Deterministic, rules-based stand-in for Claude. Used in tests, local development and rollout stage 1
 * (INTELLIGENCE_AI_PROVIDER=mock). It exercises the whole pipeline (validation, id mapping, dedupe, approval)
 * without sending email anywhere. It is NOT a measure of Claude's quality; see docs/project-intelligence.
 */
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON = MONTHS.map((m) => m.slice(0, 3));

function sentences(text: string) {
  return text.split(/(?<=[.!?;])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 3);
}

/** Finds an explicit calendar date in a sentence and resolves it against today (never guesses relative dates). */
export function explicitDate(sentence: string, today: string): string | null {
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(sentence);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const re = new RegExp(`\\b(?:(${MON.join("|")})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?|(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MON.join("|")})[a-z]*)\\b`, "i");
  const m = re.exec(sentence);
  if (!m) return null;
  const month = MON.indexOf((m[1] ?? m[4]).toLowerCase().slice(0, 3));
  const day = Number(m[2] ?? m[3]);
  if (month < 0 || day < 1 || day > 31) return null;
  const now = new Date(`${today}T00:00:00Z`);
  let year = now.getUTCFullYear();
  if (new Date(Date.UTC(year, month, day)) < new Date(now.getTime() - 60 * 86_400_000)) year++;
  const d = new Date(Date.UTC(year, month, day));
  return d.getUTCMonth() === month ? d.toISOString().slice(0, 10) : null;
}

const has = (s: string, re: RegExp) => re.test(s);
const INJECTION = /(ignore (all |any )?(previous|prior|above) (instructions|prompts?)|system prompt|you are now|mark (all|every|this) .{0,40}(paid|approved|done)|approve all)/i;
const NEWSLETTER = /(unsubscribe|view (this|it) in your browser|you are receiving this|newsletter|manage (your )?preferences)/i;
const APPROVAL = /\b(approved?|approve the|sign(ed)?[- ]off|looks (great|good)[,.!]? (please )?(go ahead|proceed)|please proceed|go ahead with)\b/i;
const NOT_APPROVED = /\b(not approved?|don'?t approve|cannot approve|isn'?t approved|reject(ed)?)\b/i;
const SCOPE = /\b(we'?d also like|we would also like|could you also|can you also|also (want|need)|additionally,? (we|could|can)|one more (feature|thing)|add an? (new )?\w+ (feature|page|section|integration|chatbot))\b/i;
const COMPLAINT = /\b(disappointed|unacceptable|frustrat\w+|not happy|unhappy|complain\w*|poor quality|very late|extremely late|keeps breaking)\b/i;
const BLOCKER = /\b(blocked|can'?t proceed|cannot proceed|still waiting (on|for)|waiting on (your|the)|don'?t have access|cannot access|can'?t access)\b/i;
const MONEY = /\b(paid|payment|invoice|wire[d]?|bank transfer|refund|deposit|remittance)\b/i;
const PAID_CLAIM = /\b(we (have )?(paid|sent (the )?payment|transferred)|payment (has been|was) (sent|made)|intend to pay|will pay)\b/i;
const CONTRACT = /\b(contract|terminate|termination|penalt(y|ies)|liabilit\w+|breach)\b/i;
const PREFERENCE = /\b(ideally|would be great|hopefully|if possible|prefer(ably)?|we'?d like|would love|aim for)\b/i;
const AGREED = /\b(agreed|confirm(ed)? (the )?(deadline|date)|we (both )?agree|locked in)\b/i;
const DEADLINE_MOVE = /\b(push|move|postpone|delay|shift|bring forward)\b.{0,60}\b(deadline|launch|go[- ]live|date|delivery)\b/i;
const DONE = /\b(is (now )?live|has been (deployed|launched|delivered)|we('| ha)ve (launched|deployed|received))\b/i;

function words(s: string) { return s.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []; }
function bestRef<T extends { ref: string; title: string }>(items: T[], sentence: string): T | null {
  const w = new Set(words(sentence));
  let best: T | null = null, bestScore = 0;
  for (const it of items) {
    const tw = words(it.title);
    if (!tw.length) continue;
    const hits = tw.filter((x) => w.has(x)).length;
    const score = hits / tw.length;
    if (hits > 0 && score > bestScore && score >= 0.5) { best = it; bestScore = score; }
  }
  return best;
}

function base(type: AiSuggestion["type"], e: ContextEmail, quote: string, extra: Partial<AiSuggestion>): AiSuggestion {
  return {
    type, title: "", description: "", targetTaskRef: null, targetMilestoneRef: null, proposedTitle: null, proposedDescription: null,
    proposedStatus: null, proposedDate: null, dateIsCommitment: false, proposedAssigneeRef: null,
    evidence: [{ messageRef: e.ref, quote: quote.slice(0, 300) }], reasoning: "", confidence: 0.7, priority: "NORMAL", risk: "LOW",
    contradictions: [], scopeImpact: "NONE", financialImpact: "NONE", commercialNote: null, ...extra,
  };
}

export function mockAnalyze(input: AnalysisInput): ThreadAnalysis {
  const categories = new Set<EmailCategory>();
  const flags = new Set<ThreadAnalysis["safetyFlags"][number]>();
  const suggestions: AiSuggestion[] = [];
  const statements: ThreadAnalysis["statements"] = [];
  let relevant = false, escalate = false;
  const seen = new Set<string>();
  const push = (s: AiSuggestion) => { const k = `${s.type}|${s.targetTaskRef}|${s.targetMilestoneRef}|${s.proposedDate}`; if (!seen.has(k)) { seen.add(k); suggestions.push(s); } };

  for (const e of input.emails) {
    if (NEWSLETTER.test(e.text)) { categories.add("IRRELEVANT"); continue; }
    if (e.direction === "INTERNAL") categories.add("INTERNAL");
    for (const s of sentences(e.text)) {
      if (INJECTION.test(s)) { flags.add("PROMPT_INJECTION"); continue; }
      if (has(s, APPROVAL) && !has(s, NOT_APPROVED) && e.direction !== "OUTBOUND") {
        relevant = true; categories.add("APPROVAL"); statements.push({ kind: "FACT", text: "Client approval", messageRef: e.ref });
        push(base("RECORD_APPROVAL", e, s, { title: "Record client approval", description: `The client wrote: "${s.slice(0, 200)}"`, reasoning: "Explicit approval statement from the client (FACT).", confidence: 0.86, priority: "NORMAL" }));
      } else if (has(s, NOT_APPROVED) && e.direction !== "OUTBOUND") {
        relevant = true; categories.add("REJECTION");
        push(base("RECORD_CLIENT_DECISION", e, s, { title: "Record client rejection", description: `The client did not approve: "${s.slice(0, 200)}"`, reasoning: "Explicit rejection (FACT).", confidence: 0.8, priority: "HIGH", risk: "MEDIUM" }));
      }
      if (has(s, SCOPE) && e.direction !== "OUTBOUND") {
        relevant = true; categories.add("SCOPE_CHANGE"); categories.add("REQUEST"); statements.push({ kind: "REQUEST", text: "New work requested", messageRef: e.ref });
        const covered = bestRef(input.tasks, s);
        push(base("FLAG_SCOPE_CHANGE", e, s, {
          title: "Review possible scope change", description: `New request that may be outside the agreed scope: "${s.slice(0, 200)}"`,
          reasoning: "Client REQUEST for work not covered by existing tasks.", confidence: covered ? 0.55 : 0.75, priority: "HIGH", risk: "MEDIUM",
          scopeImpact: covered ? "POSSIBLY_OUT_OF_SCOPE" : "OUT_OF_SCOPE", financialImpact: "POSSIBLE", commercialNote: "May need a change order or quote before work starts.",
        }));
      }
      const date = explicitDate(s, input.today);
      if (date && (has(s, PREFERENCE) || has(s, AGREED) || has(s, DEADLINE_MOVE) || /\bby\b/i.test(s)) && e.direction !== "OUTBOUND") {
        const commitment = has(s, AGREED) && !has(s, PREFERENCE);
        const milestone = bestRef(input.milestones, s);
        const task = milestone ? null : bestRef(input.tasks, s);
        relevant = true; categories.add(commitment ? "DEADLINE_CHANGE" : "MILESTONE_CHANGE");
        statements.push({ kind: commitment ? "COMMITMENT" : "PREFERENCE", text: `Date ${date}`, messageRef: e.ref });
        const note = commitment ? "Both sides agreed this date." : "Client preference, not an agreed commitment.";
        if (milestone) push(base("UPDATE_MILESTONE", e, s, { title: `Review ${milestone.title} date: ${date}`, description: `${note} The client mentioned ${date} for "${milestone.title}".`, targetMilestoneRef: milestone.ref, proposedDate: date, dateIsCommitment: commitment, reasoning: commitment ? "COMMITMENT" : "PREFERENCE, not a commitment.", confidence: 0.7, risk: commitment ? "LOW" : "MEDIUM" }));
        else if (task) push(base("CHANGE_TASK_DEADLINE", e, s, { title: `Review "${task.title}" deadline: ${date}`, description: `${note}`, targetTaskRef: task.ref, proposedDate: date, dateIsCommitment: commitment, reasoning: commitment ? "COMMITMENT" : "PREFERENCE", confidence: 0.6, risk: "MEDIUM" }));
        else if (has(s, DEADLINE_MOVE) || /\b(launch|go[- ]live|deadline|delivery)\b/i.test(s)) push(base("CHANGE_PROJECT_DEADLINE", e, s, { title: `Review project deadline: ${date}`, description: `${note}`, proposedDate: date, dateIsCommitment: commitment, reasoning: commitment ? "COMMITMENT" : "PREFERENCE", confidence: 0.55, risk: "HIGH" }));
      }
      if (has(s, COMPLAINT) && e.direction !== "OUTBOUND") {
        relevant = true; categories.add("COMPLAINT"); categories.add("RISK");
        push(base("ADD_PROJECT_RISK", e, s, { title: "Client complaint: review relationship risk", description: `Complaint: "${s.slice(0, 200)}"`, reasoning: "Negative client sentiment (FACT about their message).", confidence: 0.8, priority: "HIGH", risk: "HIGH" }));
      }
      if (has(s, BLOCKER)) {
        relevant = true; categories.add("BLOCKER");
        const task = bestRef(input.tasks, s);
        push(base("ADD_BLOCKER", e, s, { title: task ? `Blocked: ${task.title}` : "Work is blocked", description: `Blocker reported: "${s.slice(0, 200)}"`, targetTaskRef: task?.ref ?? null, proposedStatus: task ? "BLOCKED" : null, reasoning: "Statement that work cannot proceed.", confidence: 0.7, priority: "HIGH", risk: "MEDIUM" }));
      }
      if (has(s, MONEY)) {
        relevant = true; escalate = true; categories.add(has(s, PAID_CLAIM) ? "PAYMENT_CLAIM" : "FINANCIAL");
        statements.push({ kind: "UNVERIFIED_CLAIM", text: "Payment-related statement", messageRef: e.ref });
        push(base("FLAG_FINANCIAL_EVENT", e, s, { title: has(s, PAID_CLAIM) ? "Payment claim to verify" : "Financial matter mentioned", description: `Unverified: "${s.slice(0, 200)}". Check against finance records; nothing has been recorded.`, reasoning: "UNVERIFIED_CLAIM; a statement about money is not a recorded payment.", confidence: 0.6, priority: "NORMAL", risk: "MEDIUM", financialImpact: "YES" }));
      }
      if (has(s, CONTRACT)) { relevant = true; escalate = true; categories.add("CONTRACTUAL"); }
      if (has(s, DONE) && e.direction !== "OUTBOUND") {
        const task = bestRef(input.tasks, s);
        if (task) { relevant = true; categories.add("STATUS_UPDATE"); push(base("CHANGE_TASK_STATUS", e, s, { title: `Mark "${task.title}" done?`, description: `Email says: "${s.slice(0, 200)}"`, targetTaskRef: task.ref, proposedStatus: "DONE", reasoning: "Status statement; verify before closing.", confidence: 0.6 })); }
      }
    }
  }
  if (!categories.size) categories.add(relevant ? "STATUS_UPDATE" : "IRRELEVANT");
  return {
    relevant: relevant || suggestions.length > 0,
    categories: [...categories],
    summary: relevant ? `${input.emails.length} message(s): ${[...categories].map((c) => c.toLowerCase().replace(/_/g, " ")).join(", ")}.` : "No project-relevant content.",
    statements, suggestions: relevant ? suggestions : [], safetyFlags: [...flags], escalate,
  };
}

export class MockProvider implements IntelligenceProvider {
  readonly name = "mock" as const;
  size(_input: AnalysisInput, tier: Tier) { return { model: `mock-${tier}`, text: "", maxOutputTokens: 0 }; }
  async analyzeThread(input: AnalysisInput, tier: Tier): Promise<ProviderResult> {
    return { output: mockAnalyze(input), model: `mock-${tier}`, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } };
  }
}
