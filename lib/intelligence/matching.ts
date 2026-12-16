import { MATCH_THRESHOLDS } from "@/lib/intelligence/types";

/**
 * Hybrid project matching. Pure scoring here; matching-store.ts loads facts and persists results.
 * Signals in priority order (score):
 *   confirmed thread link 100 > project reference 96 > project label 93 > confirmed contact 88 > unique domain 78
 *   > name/alias 62-70 > task name 58 > keyword 56 > Claude semantic ≤ 60 (never enough on its own).
 * Additional distinct signals add +4 each (cap 100). The member being on the project adds +4 but never matches alone.
 * Auto-association (score ≥ auto threshold) additionally needs deterministic evidence, no ambiguity, and an explicit
 * sharing rule; model confidence alone is never enough. Manual corrections (rejected links, ignore rules) win.
 * Tracked email (score 95): an address or domain a project editor tracks on the project. It counts for mailboxes
 * of that project's members (and of whoever added it), and files the thread by itself when the mailbox owner
 * allows project sharing, or tracked the address themselves.
 */
export type SignalKind = "THREAD_LINK" | "TRACKED" | "REFERENCE" | "LABEL" | "CONTACT" | "DOMAIN" | "SHARED_DOMAIN" | "SHARED_CONTACT" | "NAME" | "ALIAS" | "TASK" | "KEYWORD" | "MEMBER" | "SEMANTIC";
export type Signal = { kind: SignalKind; detail: string; score: number; deterministic: boolean; autoShare: boolean };

export type ThreadFacts = {
  gmailThreadId: string; subject: string; text: string; participants: string[]; labelIds: string[];
  ownerUserId: string; ownerAddresses: string[]; ownerAllowsSharing: boolean;
  internalDomains?: string[];
};
export type ProjectRule = { kind: string; value: string; autoShare: boolean; ownerUserId: string | null };
export type ProjectFacts = {
  id: string; slug: string; title: string; clientName: string;
  contactAddresses: string[]; contactDomains: string[]; rules: ProjectRule[]; taskTitles: string[]; memberIds: string[];
  /** addresses / domains a project editor chose to track (Communications tab): their mail is filed here by itself. `by` = who added it */
  tracked?: { kind: "ADDRESS" | "DOMAIN"; value: string; by: string | null }[];
  /** link already recorded for this thread: CONFIRMED overrides scoring, REJECTED removes the project */
  existingLink?: "CONFIRMED" | "REJECTED" | "SUGGESTED" | null;
};
export type Candidate = { projectId: string; score: number; signals: Signal[]; deterministic: boolean; autoShareEligible: boolean; /** the mailbox owner tracked this address on the project themselves */ ownerConsent?: boolean };
export type MatchAction = "AUTO_ASSIGN" | "CONFIRM" | "UNASSIGNED" | "IGNORE";
export type MatchResult = { candidates: Candidate[]; ambiguous: boolean; action: MatchAction; autoAssign: string[]; reasons: string[] };
export type SemanticHint = { projectId: string; confidence: number; reason: string };

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** whole-word, case-insensitive containment; short or generic phrases never match */
export function mentions(text: string, phrase: string, minLength = 4) {
  const p = norm(phrase.trim());
  if (p.length < minLength || GENERIC.has(p)) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escape(p)}($|[^\\p{L}\\p{N}])`, "u").test(norm(text));
}
const GENERIC = new Set(["project", "website", "design", "update", "meeting", "invoice", "proposal", "test", "general", "support", "marketing", "app", "the project"]);
const domainOf = (a: string) => a.split("@")[1]?.toLowerCase() ?? "";
export const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com", "live.com", "aol.com", "proton.me", "protonmail.com"]);

export function scoreThread(thread: ThreadFacts, projects: ProjectFacts[], ignoreRules: ProjectRule[] = [], semantic: SemanticHint[] = []): MatchResult {
  const own = new Set([...thread.ownerAddresses.map((a) => a.toLowerCase())]);
  const internal = new Set((thread.internalDomains ?? []).map((d) => d.toLowerCase()));
  const external = thread.participants.map((a) => a.toLowerCase()).filter((a) => !own.has(a) && !internal.has(domainOf(a)));
  const haystack = `${thread.subject}\n${thread.text}`;

  for (const rule of ignoreRules) {
    const v = rule.value.toLowerCase();
    if ((rule.kind === "IGNORE_THREAD" && rule.value === thread.gmailThreadId) || (rule.kind === "IGNORE_ADDRESS" && external.length > 0 && external.every((a) => a === v)) || (rule.kind === "IGNORE_DOMAIN" && external.length > 0 && external.every((a) => domainOf(a) === v))) {
      return { candidates: [], ambiguous: false, action: "IGNORE", autoAssign: [], reasons: [`ignored by your rule (${rule.kind.toLowerCase().replace("ignore_", "")})`] };
    }
  }

  // which projects claim each address/domain: a shared one is weaker evidence
  const addressOwners = new Map<string, number>(), domainOwners = new Map<string, number>();
  for (const p of projects) {
    for (const a of new Set(p.contactAddresses.map((x) => x.toLowerCase()))) addressOwners.set(a, (addressOwners.get(a) ?? 0) + 1);
    for (const d of new Set(p.contactDomains.map((x) => x.toLowerCase()))) domainOwners.set(d, (domainOwners.get(d) ?? 0) + 1);
  }

  const candidates: Candidate[] = [];
  for (const p of projects) {
    if (p.existingLink === "REJECTED") continue;
    const signals: Signal[] = [];
    const add = (kind: SignalKind, detail: string, score: number, deterministic: boolean, autoShare = false) => signals.push({ kind, detail, score, deterministic, autoShare });
    const rules = p.rules.filter((r) => r.ownerUserId === null || r.ownerUserId === thread.ownerUserId);

    if (p.existingLink === "CONFIRMED") add("THREAD_LINK", "thread already confirmed for this project", 100, true, true);
    for (const r of rules.filter((r) => r.kind === "THREAD" && r.value === thread.gmailThreadId)) add("THREAD_LINK", "thread linked by rule", 100, true, r.autoShare);
    const refs = [...rules.filter((r) => r.kind === "REFERENCE").map((r) => ({ v: r.value, auto: r.autoShare })), { v: p.slug, auto: false }];
    for (const ref of refs) if (ref.v.length >= 5 && /[-\d]/.test(ref.v) && mentions(haystack, ref.v, 5)) { add("REFERENCE", `project reference "${ref.v}"`, 96, true, ref.auto); break; }
    for (const r of rules.filter((r) => r.kind === "LABEL")) if (thread.labelIds.includes(r.value)) add("LABEL", `Gmail label`, 93, true, r.autoShare);
    // tracked by a project editor: applies to mail of the project's team (and of whoever added it)
    let ownTracking = false;
    for (const t of p.tracked ?? []) {
      if (!(p.memberIds.includes(thread.ownerUserId) || t.by === thread.ownerUserId)) continue;
      const v = t.value.toLowerCase();
      const hit = t.kind === "ADDRESS" ? external.includes(v) : !FREE_MAIL.has(v) && external.some((a) => domainOf(a) === v);
      if (!hit) continue;
      add("TRACKED", `tracked ${t.kind === "ADDRESS" ? "address" : "domain"} ${v}`, 95, true, true);
      if (t.by === thread.ownerUserId) ownTracking = true;
    }
    for (const a of external) {
      if (p.contactAddresses.some((c) => c.toLowerCase() === a)) {
        if ((addressOwners.get(a) ?? 0) === 1) add("CONTACT", `confirmed contact ${a}`, 88, true);
        else add("SHARED_CONTACT", `contact ${a} (also on other projects)`, 66, false);
      }
    }
    for (const d of new Set(external.map(domainOf))) {
      if (FREE_MAIL.has(d)) continue;
      if (p.contactDomains.some((c) => c.toLowerCase() === d)) {
        if ((domainOwners.get(d) ?? 0) === 1) add("DOMAIN", `client domain ${d}`, 78, true);
        else add("SHARED_DOMAIN", `domain ${d} (shared by several projects)`, 52, false);
      }
    }
    if (mentions(thread.subject, p.title)) add("NAME", `project name in subject`, 70, false);
    else if (mentions(haystack, p.title)) add("NAME", `project name mentioned`, 62, false);
    for (const r of rules.filter((r) => r.kind === "ALIAS")) if (mentions(haystack, r.value)) { add("ALIAS", `alias "${r.value}"`, 64, false); break; }
    for (const t of p.taskTitles) if (t.trim().length >= 12 && mentions(haystack, t, 12)) { add("TASK", `task "${t.slice(0, 60)}"`, 58, false); break; }
    for (const r of rules.filter((r) => r.kind === "KEYWORD")) if (mentions(haystack, r.value)) { add("KEYWORD", `keyword "${r.value}"`, 56, false); break; }
    const hint = semantic.find((h) => h.projectId === p.id);
    if (hint && hint.confidence > 0) add("SEMANTIC", `AI similarity: ${hint.reason.slice(0, 120)}`, Math.round(Math.min(1, hint.confidence) * 60), false);

    if (!signals.length) continue;
    if (p.memberIds.includes(thread.ownerUserId)) add("MEMBER", "you are on this project", 0, false);
    const ranked = signals.filter((s) => s.kind !== "MEMBER").sort((a, b) => b.score - a.score);
    const distinctKinds = new Set(ranked.map((s) => s.kind)).size;
    let score = ranked[0].score + 4 * (distinctKinds - 1) + (signals.some((s) => s.kind === "MEMBER") ? 4 : 0);
    score = Math.min(100, score);
    // model confidence alone can never reach the confirmation threshold
    if (ranked.every((s) => s.kind === "SEMANTIC")) score = Math.min(score, MATCH_THRESHOLDS.suggest - 1);
    const deterministic = ranked.some((s) => s.deterministic);
    candidates.push({ projectId: p.id, score, signals, deterministic, autoShareEligible: signals.some((s) => s.autoShare), ownerConsent: ownTracking });
  }

  candidates.sort((a, b) => b.score - a.score || Number(a.projectId) - Number(b.projectId));
  const viable = candidates.filter((c) => c.score >= MATCH_THRESHOLDS.suggest);
  const ambiguous = viable.length > 1 && viable[0].score - viable[1].score < 10 && !(viable[0].deterministic && viable[1].deterministic);
  const autoAssign = ambiguous ? [] : viable.filter((c) => c.score >= MATCH_THRESHOLDS.auto && c.deterministic && c.autoShareEligible && (thread.ownerAllowsSharing || c.ownerConsent)).map((c) => c.projectId);
  const action: MatchAction = autoAssign.length ? "AUTO_ASSIGN" : viable.length ? "CONFIRM" : "UNASSIGNED";
  const reasons = viable.length
    ? viable.slice(0, 3).map((c) => `${c.score}: ${c.signals.filter((s) => s.kind !== "MEMBER").map((s) => s.detail).join(", ")}`)
    : candidates.length ? [`best score ${candidates[0].score} is below ${MATCH_THRESHOLDS.suggest}`] : ["no project signals"];
  if (ambiguous) reasons.unshift("several projects match with similar strength; please choose");
  return { candidates, ambiguous, action, autoAssign, reasons };
}
