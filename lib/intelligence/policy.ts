import { aboutProduct, ALIKE, mentioned, SAME, sameScript, similarity } from "@/lib/intelligence/messages-text";
import type { AutomationMode, Intent, ReviewReason, Scope, SenderCategory } from "@/lib/intelligence/types";

/**
 * Scope and automation rules. Pure and deterministic: the AI proposes, these functions decide, and what they need is
 * read from the database. The AI's own confidence can only make an item wait, never let it through by itself.
 */

export type ScopeItem = { ref: string; text: string };
export type ApprovedScope = { /** null: the project has no approved plan */ planId: string | null; approved: ScopeItem[]; excluded: ScopeItem[] };
export const NO_SCOPE: ApprovedScope = { planId: null, approved: [], excluded: [] };

/** What an AI answer claims about scope, checked against the approved plan. Anything that can't be shown is UNCERTAIN. */
export function decideScope(claim: { impact: string; refs: string[]; text: string; /** the sender's own words */ said: string; onExistingItem: boolean; /** something new is asked for, not a defect or worry about what exists */ newWork?: boolean }, plan: ApprovedScope): { scope: Scope; basis: string | null; noPlan: boolean } {
  if (!plan.planId) return { scope: "UNCERTAIN", basis: null, noPlan: true };
  const excluded = plan.excluded.find((x) => claim.refs.includes(x.ref)) ?? plan.excluded.find((x) => mentioned(x.text, claim.text) >= ALIKE);
  if (excluded) return { scope: "OUT_OF_SCOPE", basis: excluded.text, noPlan: false };
  // "outside" is only certain when the plan excludes it; work the plan is silent about may be a change
  if (claim.impact === "OUT_OF_SCOPE" || claim.impact === "POSSIBLY_OUT_OF_SCOPE") return { scope: "POTENTIAL_SCOPE_CHANGE", basis: null, noPlan: false };
  // the AI's pointer to the plan must hold up: the message itself has to share a word with the item it is said to belong to, or, for a
  // defect or worry, at least speak about the product. Only where the languages differ does the AI's own title count.
  const approved = plan.approved.find((x) => claim.refs.includes(x.ref) && (mentioned(x.text, sameScript(x.text, claim.said) ? claim.said : claim.text) > 0 || (!claim.newWork && aboutProduct(claim.said))));
  if (claim.impact === "IN_SCOPE" && (approved || claim.onExistingItem)) return { scope: "IN_SCOPE", basis: approved?.text ?? null, noPlan: false };
  return { scope: "UNCERTAIN", basis: null, noPlan: false };
}

export type KnownTask = { id: string; title: string; status: string };
/** The task most like this title, if any is alike enough to matter. Open work wins over finished work. */
export function similarTask(title: string, tasks: KnownTask[]): { task: KnownTask; score: number } | null {
  let best: { task: KnownTask; score: number } | null = null;
  for (const task of tasks) {
    const score = similarity(title, task.title);
    if (score < (task.status === "DONE" ? SAME : ALIKE)) continue;
    if (!best || score > best.score || (score === best.score && best.task.status === "DONE" && task.status !== "DONE")) best = { task, score };
  }
  return best;
}

/** Projects whose team is at work. Planned, paused, finished and cancelled ones get no task by themselves. */
export const WORKING_STATUSES = ["ACTIVE", "REVIEW"];
export const MIN_AUTO_CONFIDENCE = 0.75;
/** Automatic tasks per project per day; the rest waits for a person. */
export const AUTO_TASKS_PER_DAY = 10;

export type PolicyInput = {
  type: string; intent: Intent; scope: Scope; noPlan: boolean; confidence: number; clear: boolean;
  sender: SenderCategory; /** the item, or anything in the messages it comes from */ money: boolean; contractual: boolean; conflicting: boolean; suspicious: boolean;
  similar: KnownTask | null; /** the AI says this exists already, without naming a task we know */ claimedDuplicate: boolean; /** the same thing was done before and is gone now: somebody took it back */ takenBack: boolean; /** for LINK_TO_TASK: does the message itself mention the task */ corroborated: boolean;
  context: { mode: AutomationMode; autoAllowed: boolean; projectStatus: string; severalProjects: boolean; sentAfterActivation: boolean; autoToday: number };
};
const WITHDRAWN: Intent[] = ["APPROVAL", "REJECTION", "DECISION", "DEADLINE_REQUEST", "PAYMENT_INFORMATION", "SCOPE_CHANGE", "ACKNOWLEDGEMENT", "GENERAL_DISCUSSION", "STATUS_UPDATE"];

/** Every reason a person must look at this item. No reasons: it may be applied by itself. */
export function reviewReasons(i: PolicyInput): ReviewReason[] {
  const r: ReviewReason[] = [], create = i.type === "CREATE_TASK", link = i.type === "LINK_TO_TASK";
  if (!create && !link) return ["NEEDS_DECISION"];
  if (i.context.mode !== "AUTO_CREATE_SAFE_TASKS") r.push("REVIEW_MODE");
  else if (!i.context.autoAllowed) r.push("AUTO_SWITCHED_OFF");
  if (!WORKING_STATUSES.includes(i.context.projectStatus)) r.push("PROJECT_NOT_ACTIVE");
  if (i.context.severalProjects) r.push("SEVERAL_PROJECTS");
  if (!i.context.sentAfterActivation) r.push("BEFORE_ACTIVATION");
  if (i.sender !== "CLIENT") r.push(i.sender === "TEAM" ? "FROM_TEAM" : "UNKNOWN_SENDER");
  if (i.suspicious) r.push("SUSPICIOUS");
  if (i.money) r.push("MONEY");
  if (i.contractual) r.push("CONTRACT");
  if (i.conflicting) r.push("CONFLICTING");
  if (i.confidence < MIN_AUTO_CONFIDENCE) r.push("UNSURE");
  if (create) {
    if (i.scope === "OUT_OF_SCOPE") r.push("OUT_OF_SCOPE");
    else if (i.scope === "POTENTIAL_SCOPE_CHANGE") r.push("SCOPE_CHANGE");
    else if (i.scope === "UNCERTAIN") r.push(i.noPlan ? "NO_APPROVED_PLAN" : "SCOPE_UNCLEAR");
    if (!i.clear) r.push("UNCLEAR");
    if (WITHDRAWN.includes(i.intent) || i.takenBack) r.push("NEEDS_DECISION");
    if (i.similar) r.push(i.similar.status === "DONE" ? "REPORTED_AGAIN" : "POSSIBLE_DUPLICATE");
    else if (i.claimedDuplicate) r.push("POSSIBLE_DUPLICATE");
    if (i.context.autoToday >= AUTO_TASKS_PER_DAY) r.push("DAILY_LIMIT");
  } else if (!i.corroborated) r.push("POSSIBLE_DUPLICATE");
  return r;
}
