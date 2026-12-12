import { gmailThreadId } from "@/lib/intelligence/thread-id";
import { domainOf, type ParsedMessage } from "@/lib/intelligence/email-parse";

/**
 * A member's sync rules. Nothing is imported unless it passes these rules; the default
 * (no labels, no approved senders, no selected threads) imports NOTHING, so connecting a
 * mailbox never pulls the whole inbox.
 */
export type SyncPreferences = {
  labelIds: string[]; approvedAddresses: string[]; approvedDomains: string[]; selectedThreadIds: string[];
  excludedAddresses: string[]; excludedDomains: string[]; excludedLabelIds: string[];
  historyStartDate: string; includeIncoming: boolean; includeOutgoing: boolean;
  allowProjectSharing: boolean; allowAiProcessing: boolean;
};

export const DEFAULT_HISTORY_DAYS = 30;
export const MAX_HISTORY_DAYS = 365;

export function defaultPreferences(now = new Date()): SyncPreferences {
  return {
    labelIds: [], approvedAddresses: [], approvedDomains: [], selectedThreadIds: [],
    excludedAddresses: [], excludedDomains: [], excludedLabelIds: ["SPAM", "TRASH"],
    historyStartDate: new Date(now.getTime() - DEFAULT_HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10),
    includeIncoming: true, includeOutgoing: true, allowProjectSharing: false, allowAiProcessing: false,
  };
}

/** Labels that never sync, whatever the member chooses. */
const ALWAYS_EXCLUDED_LABELS = ["SPAM", "TRASH", "DRAFT", "CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL"];
/** Senders that are newsletters/automation. They still sync if explicitly approved by address. */
const BULK_SENDER = /^(no-?reply|do-?not-?reply|newsletter|news|marketing|notifications?|mailer-daemon|bounce)[@+.]/i;

export type Eligibility = { eligible: boolean; reason: string };

export function hasAnySource(p: SyncPreferences) {
  return p.labelIds.length + p.approvedAddresses.length + p.approvedDomains.length + p.selectedThreadIds.length > 0;
}

/** Gmail search query that narrows the server-side listing to the member's sources (eligibility is re-checked locally). */
export function gmailQuery(p: SyncPreferences): string | null {
  if (!hasAnySource(p)) return null;
  const after = `after:${p.historyStartDate.replaceAll("-", "/")}`;
  const senders = [...p.approvedAddresses, ...p.approvedDomains.map((d) => `@${d}`)];
  const who = senders.length ? `{${senders.map((s) => `from:${s} to:${s} cc:${s}`).join(" ")}}` : "";
  const exclusions = [...ALWAYS_EXCLUDED_LABELS.filter((l) => l.startsWith("CATEGORY_")).map((l) => `-category:${l.slice(9).toLowerCase()}`), "-in:spam", "-in:trash", "-in:drafts"];
  return [after, who, ...exclusions].filter(Boolean).join(" ");
}

export function checkEligibility(m: Pick<ParsedMessage, "threadId" | "labelIds" | "from" | "to" | "cc" | "direction" | "sentAt">, p: SyncPreferences): Eligibility {
  const labels = new Set(m.labelIds);
  if ([...ALWAYS_EXCLUDED_LABELS, ...p.excludedLabelIds].some((l) => labels.has(l))) return { eligible: false, reason: "excluded label" };
  const participants = [m.from.address, ...m.to, ...m.cc].filter(Boolean).map((a) => a.toLowerCase());
  const excludedAddr = new Set(p.excludedAddresses.map((a) => a.toLowerCase()));
  const excludedDom = new Set(p.excludedDomains.map((d) => d.toLowerCase()));
  // an exclusion on the sender always wins; on another participant it wins unless the thread was hand-picked
  if (excludedAddr.has(m.from.address) || excludedDom.has(domainOf(m.from.address))) return { eligible: false, reason: "excluded sender" };
  if (m.direction === "OUTBOUND" && !p.includeOutgoing) return { eligible: false, reason: "outgoing mail not included" };
  if (m.direction !== "OUTBOUND" && !p.includeIncoming) return { eligible: false, reason: "incoming mail not included" };
  if (m.sentAt && m.sentAt.toISOString().slice(0, 10) < p.historyStartDate) return { eligible: false, reason: "before history start date" };
  if (p.selectedThreadIds.includes(m.threadId)) return { eligible: true, reason: "selected thread" };
  if (participants.some((a) => excludedAddr.has(a) || excludedDom.has(domainOf(a)))) return { eligible: false, reason: "excluded participant" };
  const approvedAddr = new Set(p.approvedAddresses.map((a) => a.toLowerCase()));
  const approvedDom = new Set(p.approvedDomains.map((d) => d.toLowerCase()));
  if (participants.some((a) => approvedAddr.has(a))) return { eligible: true, reason: "approved address" };
  if (BULK_SENDER.test(m.from.address)) return { eligible: false, reason: "bulk or automated sender" };
  if (participants.some((a) => approvedDom.has(domainOf(a)))) return { eligible: true, reason: "approved domain" };
  if (p.labelIds.some((l) => labels.has(l))) return { eligible: true, reason: "selected label" };
  return { eligible: false, reason: "no matching sync rule" };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const LABEL = /^[A-Za-z0-9_\-/ .]{1,100}$/;

function list(value: unknown, test: RegExp, max: number, lower = true): string[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) throw new Error(`Too many entries (maximum ${max}).`);
  const out = value.map((v) => (typeof v === "string" ? (lower ? v.trim().toLowerCase() : v.trim()) : ""));
  const bad = out.find((v) => !test.test(v));
  if (bad !== undefined) throw new Error(`Invalid entry: ${bad.slice(0, 60) || "(empty)"}`);
  return [...new Set(out)];
}

/** Thread entries may be API IDs, Gmail web codes or whole Gmail addresses; all are stored as API IDs. */
function threadIds(value: unknown, max: number): string[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) throw new Error(`Too many entries (maximum ${max}).`);
  return [...new Set(value.map((v) => {
    const id = typeof v === "string" ? gmailThreadId(v) : null;
    if (!id) throw new Error(`Invalid entry: ${String(v).slice(0, 60) || "(empty)"}`);
    return id;
  }))];
}

/** Validates a preferences update from the API. Throws Error with a user-facing message. */
export function validatePreferences(input: Record<string, unknown>, current: SyncPreferences, now = new Date()): SyncPreferences {
  const next = { ...current };
  if ("labelIds" in input) next.labelIds = list(input.labelIds, LABEL, 50, false);
  if ("approvedAddresses" in input) next.approvedAddresses = list(input.approvedAddresses, EMAIL, 500);
  if ("approvedDomains" in input) next.approvedDomains = list(input.approvedDomains, DOMAIN, 200);
  if ("selectedThreadIds" in input) next.selectedThreadIds = threadIds(input.selectedThreadIds, 500);
  if ("excludedAddresses" in input) next.excludedAddresses = list(input.excludedAddresses, EMAIL, 500);
  if ("excludedDomains" in input) next.excludedDomains = list(input.excludedDomains, DOMAIN, 200);
  if ("excludedLabelIds" in input) next.excludedLabelIds = list(input.excludedLabelIds, LABEL, 50, false);
  for (const key of ["includeIncoming", "includeOutgoing", "allowProjectSharing", "allowAiProcessing"] as const) {
    if (key in input) {
      if (typeof input[key] !== "boolean") throw new Error(`${key} must be true or false.`);
      next[key] = input[key] as boolean;
    }
  }
  if ("historyStartDate" in input) {
    const d = input.historyStartDate;
    if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw new Error("Use a valid YYYY-MM-DD history start date.");
    const earliest = new Date(now.getTime() - MAX_HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10);
    if (d < earliest) throw new Error(`History can go back at most ${MAX_HISTORY_DAYS} days.`);
    if (d > now.toISOString().slice(0, 10)) throw new Error("History start date cannot be in the future.");
    next.historyStartDate = d;
  }
  if (!next.includeIncoming && !next.includeOutgoing) throw new Error("Include incoming mail, outgoing mail, or both.");
  return next;
}
