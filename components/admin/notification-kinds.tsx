import { AtSign, Bell, Bot, BriefcaseBusiness, FileText, Gauge, Inbox, ListTodo, Mail, MonitorPlay, type LucideIcon } from "lucide-react";

export type NotificationGroup = { kind: string; count: number; href: string; latest: string | null };
export type NotificationItem = { id: string; kind: string; title: string; href: string; created_at: string };

type KindInfo = { key: string; Icon: LucideIcon; one: string; many: string; tone: string };

const KINDS: Record<string, KindInfo> = {
  TASK_ASSIGNMENT: { key: "tasks", Icon: ListTodo, one: "new task", many: "new tasks", tone: "amber" },
  PROJECT_ASSIGNMENT: { key: "projects", Icon: BriefcaseBusiness, one: "new project", many: "new projects", tone: "green" },
  MENTION: { key: "mentions", Icon: AtSign, one: "mention", many: "mentions", tone: "blue" },
  DOCUMENT_ASSIGNMENT: { key: "documents", Icon: FileText, one: "document to review", many: "documents to review", tone: "green" },
  NEW_MESSAGE: { key: "messages", Icon: Inbox, one: "new message", many: "new messages", tone: "violet" },
};
const AI: KindInfo = { key: "ai", Icon: Bot, one: "intelligence update", many: "intelligence updates", tone: "violet" };
const GMAIL: KindInfo = { key: "gmail", Icon: Mail, one: "Gmail alert", many: "Gmail alerts", tone: "red" };
const EMAIL: KindInfo = { key: "email", Icon: Mail, one: "new email", many: "new emails", tone: "blue" };
const DEMO: KindInfo = { key: "demos", Icon: MonitorPlay, one: "demo update", many: "demo updates", tone: "green" };
const PRODUCTION: KindInfo = { key: "production", Icon: Gauge, one: "AI product alert", many: "AI product alerts", tone: "amber" };
const OTHER: KindInfo = { key: "other", Icon: Bell, one: "update", many: "updates", tone: "blue" };

export function kindInfo(kind: string): KindInfo {
  if (KINDS[kind]) return KINDS[kind];
  if (kind.startsWith("GMAIL_")) return GMAIL;
  if (kind.startsWith("EMAIL_")) return EMAIL;
  if (kind.startsWith("AI_")) return AI;
  if (kind.startsWith("DEMO_")) return DEMO;
  if (kind.startsWith("PRODUCTION_")) return PRODUCTION;
  return OTHER;
}

/** Merges the server's per-kind counts into one line per family (all AI kinds together, all Gmail kinds together). */
export function summarise(groups: NotificationGroup[]) {
  const merged = new Map<string, { info: KindInfo; count: number; href: string }>();
  for (const g of groups) {
    const info = kindInfo(g.kind);
    const prev = merged.get(info.key);
    if (prev) prev.count += g.count;
    else merged.set(info.key, { info, count: g.count, href: g.href });
  }
  return [...merged.values()].sort((a, b) => b.count - a.count);
}

/** Lets the side panel badge follow changes made on the Notifications page. */
export const announceUnread = (unread: number) => window.dispatchEvent(new CustomEvent("gx-unread", { detail: unread }));
