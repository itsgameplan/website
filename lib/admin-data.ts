import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { prisma, pool } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { auth } from "@/lib/auth";
import { isAdmin, type AppRole, type AppUser } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { folderHue } from "@/lib/folder-color";
import { countDemoLinks } from "@/lib/project-demos";
import type { FormMessage, MessageKind } from "@/lib/messages";
import { listInbox, type Box } from "@/lib/message-inbox";

/**
 * Read side of the admin workspace, on Prisma. Pages call these on the server and stream the result
 * straight into the panels (no client fetch waterfall); the /api routes call the same functions for
 * filter changes and reloads, so both always return the same shapes.
 */

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const str = (n: bigint | number | null | undefined) => String(n ?? 0);
const DAY = 86_400_000;
const today = () => new Date(new Date().toISOString().slice(0, 10)); // UTC midnight, matches DATE columns

/* ───────────────────────── session ───────────────────────── */

/** The signed-in staff member, read once per request (React cache) however many components ask. */
export const currentUser = cache(async (): Promise<AppUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() }).catch(() => null);
  if (!session) return null;
  const role = await prisma.app_user_role.findFirst({ where: { user_id: session.user.id, disabled_at: null }, select: { role: true } });
  return role ? { id: session.user.id, name: session.user.name, email: session.user.email, role: role.role as AppRole } : null;
});

export async function unreadNotifications(userId: string) {
  return prisma.project_notification.count({ where: { user_id: userId, read_at: null } });
}

/* ───────────────────────── projects ───────────────────────── */

export type ProjectCard = {
  id: number; slug: string; title: string; icon: string; client_name: string; description: string; status: string; priority: string;
  start_date: string | null; due_date: string | null; staging_url: string | null; production_url: string | null; updated_at: string; folder_id: number | null;
  progress: number | null; task_count: number; done_count: number; team: { id: string; name: string; email: string }[];
};

const STATUSES = ["PLANNED", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Bad filter input → 400 through the routes' existing ProjectError handling. */
export class QueryError extends ProjectError {}

/** Projects the user may see: everything for admins, otherwise only the ones they are a member of. */
function visibleProjects(user: AppUser): Prisma.projectWhereInput {
  return isAdmin(user) ? { archived: false } : { archived: false, project_member: { some: { user_id: user.id } } };
}

/** Task weight per project → { progress %, task count, done count } in one grouped query. */
async function progressFor(ids: bigint[]) {
  const out = new Map<string, { total: number; done: number; count: number; doneCount: number }>();
  if (!ids.length) return out;
  const groups = await prisma.project_task.groupBy({ by: ["project_id", "status"], where: { project_id: { in: ids } }, _sum: { weight: true }, _count: { _all: true } });
  for (const g of groups) {
    const key = String(g.project_id);
    const p = out.get(key) ?? { total: 0, done: 0, count: 0, doneCount: 0 };
    p.total += g._sum.weight ?? 0;
    p.count += g._count._all;
    if (g.status === "DONE") { p.done += g._sum.weight ?? 0; p.doneCount += g._count._all; }
    out.set(key, p);
  }
  return out;
}

const projectInclude = {
  project_member: { select: { user: { select: { id: true, name: true, email: true } } }, orderBy: { user: { name: "asc" } } },
} satisfies Prisma.projectInclude;
type ProjectRow = Prisma.projectGetPayload<{ include: typeof projectInclude }>;

async function toCards(rows: ProjectRow[]): Promise<ProjectCard[]> {
  const progress = await progressFor(rows.map((r) => r.id));
  return rows.map((p) => {
    const t = progress.get(String(p.id));
    return {
      id: Number(p.id), slug: p.slug, title: p.title, icon: p.icon, client_name: p.client_name, description: p.description,
      status: p.status, priority: p.priority, start_date: iso(p.start_date), due_date: iso(p.due_date),
      staging_url: p.staging_url, production_url: p.production_url, updated_at: p.updated_at.toISOString(), folder_id: p.folder_id == null ? null : Number(p.folder_id),
      progress: t && t.total > 0 ? Math.round((100 * t.done) / t.total) : null,
      task_count: t?.count ?? 0, done_count: t?.doneCount ?? 0,
      team: p.project_member.map((m) => m.user),
    };
  });
}

export async function listProjects(user: AppUser, query: URLSearchParams) {
  const page = Math.max(1, Math.min(100_000, Number(query.get("page")) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(query.get("pageSize")) || 20));
  const search = (query.get("search") ?? "").trim().slice(0, 160);
  const status = query.get("status") || null;
  if (status && !STATUSES.includes(status as (typeof STATUSES)[number])) throw new QueryError("Invalid project status.");
  const memberId = query.get("memberId")?.trim() || null;
  if (memberId && memberId.length > 255) throw new QueryError("Invalid team member.");
  const dueFrom = query.get("dueFrom") || null, dueTo = query.get("dueTo") || null;
  for (const d of [dueFrom, dueTo]) if (d && (!DATE.test(d) || Number.isNaN(Date.parse(d)))) throw new QueryError("Use a valid YYYY-MM-DD date.");
  if (dueFrom && dueTo && dueTo < dueFrom) throw new QueryError("Due date range is invalid.");
  // folder: "" = everything, "none" = unfiled, otherwise a folder id
  const folder = query.get("folder") || null;
  if (folder && folder !== "none" && !/^[1-9]\d*$/.test(folder)) throw new QueryError("Invalid folder.");
  const orders: Record<string, Prisma.projectOrderByWithRelationInput[]> = {
    updated: [{ updated_at: "desc" }, { id: "desc" }],
    due: [{ due_date: { sort: "asc", nulls: "last" } }, { id: "desc" }],
    title: [{ title: "asc" }, { id: "desc" }],
    status: [{ status: "asc" }, { id: "desc" }],
  };
  const orderBy = orders[query.get("sort") ?? "updated"];
  if (!orderBy) throw new QueryError("Invalid project sort.");

  const where: Prisma.projectWhereInput = {
    AND: [
      visibleProjects(user),
      search ? { OR: [{ title: { contains: search, mode: "insensitive" } }, { client_name: { contains: search, mode: "insensitive" } }, { slug: { contains: search, mode: "insensitive" } }] } : {},
      status ? { status } : {},
      memberId ? { project_member: { some: { user_id: memberId } } } : {},
      folder ? { folder_id: folder === "none" ? null : BigInt(folder) } : {},
      dueFrom || dueTo ? { due_date: { ...(dueFrom ? { gte: new Date(dueFrom) } : {}), ...(dueTo ? { lte: new Date(dueTo) } : {}) } } : {},
    ],
  };
  const [total, rows] = await Promise.all([
    prisma.project.count({ where }),
    prisma.project.findMany({ where, orderBy, include: projectInclude, take: pageSize, skip: (page - 1) * pageSize }),
  ]);
  return { projects: await toCards(rows), total, page, pageSize };
}

/** how many of a folder's projects are named on its card */
const FOLDER_PREVIEW = 4;

/**
 * Every folder with its colour, how many of the user's visible projects it holds and the most recently updated few
 * of them (shown on the folder's card), plus the unfiled and overall counts.
 */
export async function listFolders(user: AppUser) {
  const visible = visibleProjects(user);
  const [folders, counts, filed] = await Promise.all([
    prisma.project_folder.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, hue: true } }),
    prisma.project.groupBy({ by: ["folder_id"], where: visible, _count: { _all: true } }),
    prisma.project.findMany({ where: { AND: [visible, { folder_id: { not: null } }] }, orderBy: [{ updated_at: "desc" }, { id: "desc" }], select: { id: true, title: true, folder_id: true }, take: 400 }),
  ]);
  const items = new Map<string, { id: number; title: string }[]>();
  for (const p of filed) {
    const list = items.get(String(p.folder_id)) ?? [];
    if (list.length < FOLDER_PREVIEW) { list.push({ id: Number(p.id), title: p.title }); items.set(String(p.folder_id), list); }
  }
  const by = new Map(counts.map((c) => [c.folder_id == null ? "none" : String(c.folder_id), c._count._all]));
  return {
    folders: folders.map((f) => ({ id: Number(f.id), name: f.name, count: by.get(String(f.id)) ?? 0, hue: folderHue(Number(f.id), f.hue), items: items.get(String(f.id)) ?? [] })),
    unfiled: by.get("none") ?? 0,
    total: counts.reduce((n, c) => n + c._count._all, 0),
  };
}
export type FoldersData = Awaited<ReturnType<typeof listFolders>>;

/** One project with its team, tasks, milestones and latest activity (the project page). Access is checked by the caller. */
export async function getProject(id: string) {
  if (!/^[1-9]\d*$/.test(id)) throw new QueryError("Invalid project ID.", 404);
  const pid = BigInt(id);
  const [row, members, tasks, milestones, activity, demoLinks] = await Promise.all([
    prisma.project.findFirst({ where: { id: pid, archived: false }, include: projectInclude }),
    prisma.project_member.findMany({
      where: { project_id: pid }, orderBy: { user: { name: "asc" } },
      select: { can_edit: true, can_view_finance: true, joined_at: true, user: { select: { id: true, name: true, email: true } } },
    }),
    prisma.project_task.findMany({ where: { project_id: pid }, orderBy: { created_at: "desc" }, include: { user: { select: { name: true } } } }),
    prisma.project_milestone.findMany({
      where: { project_id: pid }, orderBy: [{ position: "asc" }, { id: "asc" }],
      include: { project_task: { select: { status: true } } },
    }),
    prisma.project_activity.findMany({ where: { project_id: pid }, orderBy: { created_at: "desc" }, take: 50, include: { user: { select: { name: true } } } }),
    countDemoLinks(id),
  ]);
  if (!row) throw new QueryError("Project not found.", 404);
  const [project] = await toCards([row]);
  return {
    project,
    members: members.map((m) => ({ ...m.user, can_edit: m.can_edit, can_view_finance: m.can_view_finance, joined_at: m.joined_at.toISOString() })),
    tasks: tasks.map(({ user, ...t }) => ({
      ...t, id: Number(t.id), project_id: Number(t.project_id), milestone_id: t.milestone_id == null ? null : Number(t.milestone_id),
      due_at: iso(t.due_at), completed_at: iso(t.completed_at), created_at: t.created_at.toISOString(), updated_at: t.updated_at.toISOString(),
      assignee_name: user?.name ?? null,
    })),
    milestones: milestones.map(({ project_task, ...m }) => ({
      ...m, id: Number(m.id), project_id: Number(m.project_id), due_date: iso(m.due_date), created_at: m.created_at.toISOString(), updated_at: m.updated_at.toISOString(),
      task_count: project_task.length, done_count: project_task.filter((t) => t.status === "DONE").length,
    })),
    demo_links: demoLinks,
    activity: activity.map(({ user, ...a }) => ({ ...a, id: Number(a.id), project_id: Number(a.project_id), created_at: a.created_at.toISOString(), actor_name: user?.name ?? null })),
  };
}
export type ProjectDetail = Awaited<ReturnType<typeof getProject>>;

/* ───────────────────────── dashboard ───────────────────────── */

export async function dashboardData(user: AppUser) {
  const visible = visibleProjects(user);
  const now = new Date();
  const day0 = today();
  const since = new Date(day0.getTime() - 13 * DAY);
  const [all, recent, dueTasks, nextMilestones, recentActivity, myTasks, activityDays] = await Promise.all([
    prisma.project.findMany({ where: visible, select: { id: true, status: true, due_date: true } }),
    prisma.project.findMany({ where: visible, orderBy: [{ updated_at: "desc" }, { id: "desc" }], include: projectInclude, take: 8 }),
    prisma.project_task.findMany({
      where: { project: visible, status: { not: "DONE" }, due_at: { not: null, lt: new Date(now.getTime() + 14 * DAY) } },
      orderBy: { due_at: "asc" }, take: 20,
      select: { id: true, project_id: true, title: true, status: true, due_at: true, project: { select: { title: true } } },
    }),
    prisma.project_milestone.findMany({
      where: { project: visible, due_date: { gte: day0, lt: new Date(day0.getTime() + 60 * DAY) } },
      orderBy: { due_date: "asc" }, take: 10,
      select: { id: true, project_id: true, title: true, due_date: true, project: { select: { title: true } }, project_task: { select: { status: true } } },
    }),
    prisma.project_activity.findMany({
      where: { project: visible }, orderBy: { created_at: "desc" }, take: 10,
      select: { id: true, project_id: true, action: true, created_at: true, project: { select: { title: true } }, user: { select: { name: true } } },
    }),
    prisma.project_task.findMany({
      where: { project: visible, assignee_id: user.id, status: { not: "DONE" } },
      orderBy: { due_at: { sort: "asc", nulls: "last" } }, take: 20,
      select: { id: true, project_id: true, title: true, status: true, due_at: true, project: { select: { title: true } } },
    }),
    prisma.project_activity.findMany({ where: { project: visible, created_at: { gte: since } }, select: { created_at: true } }),
  ]);

  const progress = await progressFor(all.map((p) => p.id));
  const sum = all.reduce((acc, p) => { const t = progress.get(String(p.id)); return acc + (t && t.total > 0 ? (100 * t.done) / t.total : 0); }, 0);
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<(typeof STATUSES)[number], number>;
  for (const p of all) if (p.status in byStatus) byStatus[p.status as keyof typeof byStatus]++;
  const perDay = new Map<string, number>();
  for (const a of activityDays) { const k = a.created_at.toISOString().slice(0, 10); perDay.set(k, (perDay.get(k) ?? 0) + 1); }
  const task = (t: (typeof dueTasks)[number]) => ({ id: Number(t.id), project_id: Number(t.project_id), title: t.title, status: t.status, due_at: iso(t.due_at), project_title: t.project.title });

  return {
    projects: await toCards(recent),
    total: all.length,
    summary: {
      total: all.length, active: byStatus.ACTIVE, completed: byStatus.COMPLETED,
      overdue: all.filter((p) => p.due_date && p.due_date < day0 && p.status !== "COMPLETED" && p.status !== "CANCELLED").length,
      overall_progress: all.length ? Math.round(sum / all.length) : 0,
      byStatus,
    },
    dueTasks: dueTasks.map(task),
    nextMilestones: nextMilestones.map((m) => ({ id: Number(m.id), project_id: Number(m.project_id), title: m.title, due_date: iso(m.due_date), project_title: m.project.title,
      task_count: m.project_task.length, done_count: m.project_task.filter((t) => t.status === "DONE").length })),
    recentActivity: recentActivity.map((a) => ({ id: Number(a.id), project_id: Number(a.project_id), action: a.action, created_at: a.created_at.toISOString(), project_title: a.project.title, actor_name: a.user?.name ?? null })),
    myTasks: myTasks.map(task),
    activityByDay: Array.from({ length: 14 }, (_, i) => { const k = new Date(since.getTime() + i * DAY).toISOString().slice(0, 10); return { day: k, count: perDay.get(k) ?? 0 }; }),
  };
}
export type DashboardData = Awaited<ReturnType<typeof dashboardData>>;

/* ───────────────────────── finance ───────────────────────── */

const MINOR = ["contract_minor", "mrr_minor", "due_minor", "collected_minor", "outstanding_minor", "overdue_minor"] as const;

/** Day-based MRR and due amounts change at midnight: rebuild yesterday's summaries, but only open a transaction when one is stale. */
async function refreshStaleSummaries() {
  const stale = await prisma.project_financial_summary.count({ where: { calculated_at: { lt: today() } } });
  if (!stale) return;
  const { rebuildFinancialSummary } = await import("@/lib/finance");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ project_id: string }>(`SELECT project_id FROM project_financial_summary WHERE calculated_at::date < CURRENT_DATE FOR UPDATE`);
    for (const row of rows) await rebuildFinancialSummary(client, Number(row.project_id));
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

export type FinanceFilters = { search?: string; status?: string; currency?: string; from?: string; to?: string; limit?: number; offset?: number };

export async function financeReport(user: AppUser, input: FinanceFilters = {}) {
  for (const d of [input.from, input.to]) if (d && (!DATE.test(d) || Number.isNaN(Date.parse(d)))) throw new QueryError("Dates must be valid YYYY-MM-DD dates.");
  if (input.from && input.to && input.from > input.to) throw new QueryError("Start date must precede end date.");
  if (input.currency && !/^[A-Z]{3}$/.test(input.currency)) throw new QueryError("Currency must be a three-letter ISO code.");
  if (input.status && !STATUSES.includes(input.status as (typeof STATUSES)[number])) throw new QueryError("Project status is invalid.");
  const limit = Number.isSafeInteger(input.limit) && input.limit! >= 1 ? Math.min(input.limit!, 100) : 50;
  const offset = Number.isSafeInteger(input.offset) && input.offset! >= 0 ? input.offset! : 0;
  const search = (input.search ?? "").trim().slice(0, 120);

  await refreshStaleSummaries();

  const project: Prisma.projectWhereInput = {
    AND: [
      visibleProjects(user),
      search ? { OR: [{ title: { contains: search, mode: "insensitive" } }, { client_name: { contains: search, mode: "insensitive" } }] } : {},
      input.status ? { status: input.status } : {},
    ],
  };
  const where: Prisma.project_financial_summaryWhereInput = { project, ...(input.currency ? { currency: input.currency } : {}) };
  const paidAt = { ...(input.from ? { gte: new Date(input.from) } : {}), ...(input.to ? { lt: new Date(new Date(input.to).getTime() + DAY) } : {}) };
  const eventScope: Prisma.project_collection_eventWhereInput = { project: { ...project, project_financial_summary: { isNot: null } }, ...(input.currency ? { currency: input.currency } : {}) };

  const [rows, totals, count, events] = await Promise.all([
    prisma.project_financial_summary.findMany({
      where, orderBy: [{ project: { title: "asc" } }, { project_id: "asc" }], take: limit, skip: offset,
      include: { project: { select: { title: true, client_name: true, status: true } } },
    }),
    prisma.project_financial_summary.groupBy({
      by: ["currency"], where, orderBy: { currency: "asc" }, _count: { _all: true },
      _sum: Object.fromEntries(MINOR.map((k) => [k, true])) as Record<(typeof MINOR)[number], true>,
    }),
    prisma.project_financial_summary.count({ where }),
    prisma.project_collection_event.findMany({
      where: { ...eventScope, ...(input.from || input.to ? { created_at: paidAt } : {}) },
      select: { delta_minor: true, created_at: true, currency: true },
    }),
  ]);

  const months = new Map<string, bigint>();
  const inRange = new Map<string, bigint>();
  for (const e of events) {
    const key = `${e.currency}|${e.created_at.toISOString().slice(0, 7)}`;
    months.set(key, (months.get(key) ?? BigInt(0)) + e.delta_minor);
    inRange.set(e.currency, (inRange.get(e.currency) ?? BigInt(0)) + e.delta_minor);
  }

  return {
    rows: rows.map((r) => ({
      id: Number(r.project_id), project_id: Number(r.project_id), title: r.project.title, client_name: r.project.client_name, status: r.project.status,
      currency: r.currency, calculated_at: r.calculated_at.toISOString(), ...Object.fromEntries(MINOR.map((k) => [k, str(r[k])])),
    })) as unknown as ({ id: number; project_id: number; title: string; client_name: string; status: string; currency: string } & Record<(typeof MINOR)[number], string>)[],
    totalsByCurrency: totals.map((t) => ({ currency: t.currency, projects: t._count._all, ...Object.fromEntries(MINOR.map((k) => [k, str(t._sum[k])])) })) as unknown as ({ currency: string; projects: number } & Record<(typeof MINOR)[number], string>)[],
    collectedInRangeByCurrency: [...inRange].sort().map(([currency, v]) => ({ currency, collected_minor: str(v) })),
    monthlyTrend: [...months].map(([k, v]) => { const [currency, billing_month] = k.split("|"); return { currency, billing_month, collected_minor: str(v) }; })
      .sort((a, b) => b.billing_month.localeCompare(a.billing_month)).slice(0, 24),
    total: count,
  };
}
export type FinanceData = Awaited<ReturnType<typeof financeReport>>;

/* ───────────────────────── messages ───────────────────────── */

type MessageRow = Prisma.form_messageGetPayload<object>;
export const toMessage = (r: MessageRow): FormMessage => ({
  id: Number(r.id), kind: r.kind as MessageKind, name: r.name, email: r.email, company: r.company, phone: r.phone,
  answers: (r.answers ?? {}) as Record<string, string>, notes: r.notes, message: r.message, locale: r.locale === "ar" ? "ar" : "en", page: r.page,
  createdAt: r.created_at.toISOString(),
});

/** Admin message list: Inbox or Replied, filtered by form and search (see lib/message-inbox.ts). */
export async function listMessages(opts: { kind?: MessageKind; search?: string; page?: number; pageSize?: number; box?: Box }) {
  return listInbox(opts);
}
export type MessagesData = Awaited<ReturnType<typeof listMessages>>;
