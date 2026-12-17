import { HOSTING_CLOSED } from "@/lib/hosting/read";
import { pool } from "@/lib/db";
import { addDays, adminToday, ADMIN_TIME_ZONE } from "@/lib/format";
import { folderHue } from "@/lib/folder-color";
import type { AiStatus, Complexity } from "@/lib/telemetry/classification";
import { countDemoLinks } from "@/lib/project-demos";
import { milestoneState, portfolioProgress, progressPercent, taskWeights, type MilestoneState } from "@/lib/progress";
import { CLOSED_STATUSES, Params, QueryError, STATUSES, overdueSql, validDay, visibleSql, type Scope } from "@/lib/read-sql";

/**
 * The workspace's read side (project list, folders, project page, dashboard) in plain SQL on the shared pool:
 * each screen is a handful of statements, the filtering, counting and grouping happen in the database, and nothing
 * loads a table to count it. Access is by Scope (see lib/read-sql.ts); the project page's caller checks membership.
 * lib/admin-data.ts wraps these for the pages and API routes.
 *
 * Query counts per call (measured on the seeded local database, before -> after) are in the task report.
 */

const iso = (d: Date | string | null | undefined) => (d == null ? null : new Date(d).toISOString());
const n = (v: unknown) => Number(v);

export type ProjectCard = {
  id: number; slug: string; title: string; icon: string; client_name: string; description: string; status: string; priority: string;
  start_date: string | null; due_date: string | null; staging_url: string | null; production_url: string | null; updated_at: string; folder_id: number | null;
  progress: number | null; task_count: number; done_count: number; team: { id: string; name: string; email: string; can_edit: boolean }[];
};

/** Everything a project card shows, in one row: the project, its task weights (lateral) and its team (lateral, JSON). */
const CARD_FROM = `project p
  LEFT JOIN LATERAL (SELECT COALESCE(SUM(t.weight), 0)::int AS total, COALESCE(SUM(t.weight) FILTER (WHERE t.status = 'DONE'), 0)::int AS done,
                            COUNT(*)::int AS cnt, (COUNT(*) FILTER (WHERE t.status = 'DONE'))::int AS done_cnt
                       FROM project_task t WHERE t.project_id = p.id) w ON true
  LEFT JOIN LATERAL (SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'email', u.email, 'can_edit', m.can_edit) ORDER BY u.name, u.id) AS team
                       FROM project_member m JOIN "user" u ON u.id = m.user_id WHERE m.project_id = p.id) tm ON true`;
const CARD_COLUMNS = `p.id, p.slug, p.title, p.icon, p.client_name, p.description, p.status, p.priority,
  to_char(p.start_date, 'YYYY-MM-DD') AS start_date, to_char(p.due_date, 'YYYY-MM-DD') AS due_date, p.staging_url, p.production_url, p.updated_at, p.folder_id,
  w.total AS total_weight, w.done AS done_weight, w.cnt AS task_count, w.done_cnt AS done_count, COALESCE(tm.team, '[]'::json) AS team`;

type Row = Record<string, unknown>;
function toCard(r: Row): ProjectCard {
  return {
    id: n(r.id), slug: String(r.slug), title: String(r.title), icon: String(r.icon), client_name: String(r.client_name), description: String(r.description),
    status: String(r.status), priority: String(r.priority), start_date: (r.start_date as string | null) ?? null, due_date: (r.due_date as string | null) ?? null,
    staging_url: (r.staging_url as string | null) ?? null, production_url: (r.production_url as string | null) ?? null, updated_at: iso(r.updated_at as Date)!,
    folder_id: r.folder_id == null ? null : n(r.folder_id),
    progress: progressPercent(n(r.done_weight), n(r.total_weight)), task_count: n(r.task_count), done_count: n(r.done_count),
    team: (r.team as ProjectCard["team"]) ?? [],
  };
}

/* ───────────────────────── project list ───────────────────────── */

const ORDERS: Record<string, string> = {
  updated: "p.updated_at DESC, p.id DESC",
  due: "p.due_date ASC NULLS LAST, p.id DESC",
  title: "p.title ASC, p.id DESC",
  status: "p.status ASC, p.id DESC",
};

/**
 * Filters: search, status, memberId, dueFrom/dueTo, folder ("none" = unfiled, else an id), overdue=1 (due before today and
 * not completed/cancelled: the dashboard's Overdue tile counts exactly this), sort, page, pageSize.
 */
export async function listProjects(scope: Scope, query: URLSearchParams, now: Date = new Date()) {
  const page = Math.max(1, Math.min(100_000, Number(query.get("page")) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(query.get("pageSize")) || 20));
  const search = (query.get("search") ?? "").trim().slice(0, 160);
  const status = query.get("status") || null;
  if (status && !STATUSES.includes(status as (typeof STATUSES)[number])) throw new QueryError("Invalid project status.");
  const memberId = query.get("memberId")?.trim() || null;
  if (memberId && memberId.length > 255) throw new QueryError("Invalid team member.");
  const dueFrom = query.get("dueFrom") || null, dueTo = query.get("dueTo") || null;
  for (const d of [dueFrom, dueTo]) if (d && !validDay(d)) throw new QueryError("Use a valid YYYY-MM-DD date.");
  if (dueFrom && dueTo && dueTo < dueFrom) throw new QueryError("Due date range is invalid.");
  const folder = query.get("folder") || null;
  if (folder && folder !== "none" && !/^[1-9]\d*$/.test(folder)) throw new QueryError("Invalid folder.");
  const overdueRaw = query.get("overdue");
  if (overdueRaw && !["1", "true", "0", "false"].includes(overdueRaw)) throw new QueryError("Invalid overdue filter.");
  const overdue = overdueRaw === "1" || overdueRaw === "true";
  const order = ORDERS[query.get("sort") ?? "updated"];
  if (!order) throw new QueryError("Invalid project sort.");

  const p = new Params();
  const where = [visibleSql(scope, p)];
  if (search) { const like = p.add(`%${search.replace(/[\\%_]/g, "\\$&")}%`); where.push(`(p.title ILIKE ${like} OR p.client_name ILIKE ${like} OR p.slug ILIKE ${like})`); }
  if (status) where.push(`p.status = ${p.add(status)}`);
  if (memberId) where.push(`EXISTS (SELECT 1 FROM project_member fm WHERE fm.project_id = p.id AND fm.user_id = ${p.add(memberId)})`);
  if (folder) where.push(folder === "none" ? `p.folder_id IS NULL` : `p.folder_id = ${p.add(folder)}::bigint`);
  if (dueFrom) where.push(`p.due_date >= ${p.add(dueFrom)}::date`);
  if (dueTo) where.push(`p.due_date <= ${p.add(dueTo)}::date`);
  if (overdue) where.push(overdueSql(p, adminToday(now)));
  const filter = where.join(" AND ");

  // one statement: the page, each row carrying the total (window count). Only a page past the end needs a second, to report the total.
  const { rows } = await pool.query(`SELECT ${CARD_COLUMNS}, COUNT(*) OVER()::int AS total_rows FROM ${CARD_FROM} WHERE ${filter} ORDER BY ${order} LIMIT ${p.add(pageSize)} OFFSET ${p.add((page - 1) * pageSize)}`, p.values);
  let total = rows.length ? n(rows[0].total_rows) : 0;
  if (!rows.length && page > 1) {
    const counted = await pool.query(`SELECT COUNT(*)::int AS n FROM project p WHERE ${filter}`, p.values.slice(0, -2));
    total = n(counted.rows[0].n);
  }
  return { projects: rows.map(toCard), total, page, pageSize };
}

/* ───────────────────────── folders ───────────────────────── */

/** how many of a folder's projects are named on its card */
const FOLDER_PREVIEW = 4;

/**
 * Folders with their colour, how many of the user's visible projects each holds and the most recently updated few of them,
 * plus the unfiled and overall counts. A folder's name can be a client's name, so people who may not manage folders
 * (`canManage` false) only get folders that hold a project they can see; those who may manage them get every folder
 * (they need empty ones to file into and rename).
 */
export async function listFolders(scope: Scope, canManage: boolean) {
  const a = new Params(), c = new Params();
  const [counts, previews] = await Promise.all([
    pool.query(`SELECT NULL::bigint AS id, NULL::text AS name, NULL::smallint AS hue, COUNT(*)::int AS n FROM project p WHERE ${visibleSql(scope, a)} AND p.folder_id IS NULL
                UNION ALL
                SELECT f.id, f.name, f.hue, COUNT(p.id)::int AS n FROM project_folder f LEFT JOIN project p ON p.folder_id = f.id AND ${visibleSql(scope, a)} GROUP BY f.id, f.name, f.hue
                ORDER BY name ASC, id ASC`, a.values),
    pool.query(`SELECT folder_id, id, title FROM (
                  SELECT p.folder_id, p.id, p.title, ROW_NUMBER() OVER (PARTITION BY p.folder_id ORDER BY p.updated_at DESC, p.id DESC) AS rn
                    FROM project p WHERE ${visibleSql(scope, c)} AND p.folder_id IS NOT NULL) t WHERE rn <= ${FOLDER_PREVIEW} ORDER BY folder_id, rn`, c.values),
  ]);
  const items = new Map<string, { id: number; title: string }[]>();
  for (const r of previews.rows) { const k = String(r.folder_id); items.set(k, [...(items.get(k) ?? []), { id: n(r.id), title: String(r.title) }]); }
  const folders = counts.rows.filter((r) => r.id != null);
  const unfiled = n(counts.rows.find((r) => r.id == null)?.n ?? 0);
  return {
    folders: folders.filter((f) => canManage || n(f.n) > 0).map((f) => ({ id: n(f.id), name: String(f.name), count: n(f.n), hue: folderHue(n(f.id), f.hue == null ? null : n(f.hue)), items: items.get(String(f.id)) ?? [] })),
    unfiled,
    total: counts.rows.reduce((sum, r) => sum + n(r.n), 0),
  };
}
export type FoldersData = Awaited<ReturnType<typeof listFolders>>;

/* ───────────────────────── one project ───────────────────────── */

/**
 * One project with its team, tasks, milestones and latest 50 activity entries (the project page). Access is checked by the
 * caller. Tasks are NOT bounded: the page lists and filters them all client-side, so a project with thousands of tasks
 * sends thousands (paging the board is a product change, not done here). Progress, and each milestone's, is computed from
 * those same tasks, so the page needs no extra aggregate queries: seven statements, in parallel.
 */
export async function getProject(id: string) {
  if (!/^[1-9]\d*$/.test(id)) throw new QueryError("Invalid project ID.", 404);
  const [project, members, tasks, milestones, activity, demoLinks, lifecycle] = await Promise.all([
    pool.query(`SELECT ${CARD_COLUMNS} FROM ${CARD_FROM} WHERE p.id = $1 AND p.archived = false`, [id]),
    pool.query(`SELECT u.id, u.name, u.email, m.can_edit, m.can_view_finance, m.joined_at FROM project_member m JOIN "user" u ON u.id = m.user_id WHERE m.project_id = $1 ORDER BY u.name, u.id`, [id]),
    pool.query(`SELECT t.*, u.name AS assignee_name, COALESCE(w.ids, '[]'::json) AS depends_on, src.sources FROM project_task t LEFT JOIN LATERAL (SELECT json_agg(json_build_object('relation', x.relation, 'source', x.source_type, 'automatic', x.automatic, 'at', x.created_at) ORDER BY x.relation, x.id) AS sources FROM project_task_source x WHERE x.task_id = t.id) src ON true LEFT JOIN "user" u ON u.id = t.assignee_id LEFT JOIN (SELECT task_id, json_agg(depends_on_id ORDER BY depends_on_id) AS ids FROM project_task_dependency WHERE project_id = $1 GROUP BY task_id) w ON w.task_id = t.id WHERE t.project_id = $1 ORDER BY t.created_at DESC, t.id DESC`, [id]),
    pool.query(`SELECT m.id, m.project_id, m.title, m.description, to_char(m.due_date, 'YYYY-MM-DD') AS due_date, m.position, m.created_at, m.updated_at FROM project_milestone m WHERE m.project_id = $1 ORDER BY m.position ASC, m.id ASC`, [id]),
    pool.query(`SELECT a.id, a.project_id, a.actor_id, a.action, a.metadata, a.created_at, u.name AS actor_name FROM project_activity a LEFT JOIN "user" u ON u.id = a.actor_id WHERE a.project_id = $1 ORDER BY a.created_at DESC, a.id DESC LIMIT 50`, [id]),
    countDemoLinks(id),
    pool.query(`SELECT p.service_status, p.completed_at, p.manager_id, ai.uses_ai, ai.complexity AS ai_complexity, ai.status AS ai_status, mu.name AS manager_name, c.demo_id, c.accepted_title, CASE WHEN ${HOSTING_CLOSED} THEN '' ELSE c.accepted_url END AS accepted_url, c.accepted_commit, c.accepted_repository, c.converted_at, cu.name AS converted_by
      FROM project p LEFT JOIN project_ai_config ai ON ai.project_id = p.id LEFT JOIN "user" mu ON mu.id = p.manager_id LEFT JOIN project_conversion c ON c.project_id = p.id LEFT JOIN demo d ON d.id = c.demo_id LEFT JOIN "user" cu ON cu.id = c.converted_by WHERE p.id = $1`, [id]),
  ]);
  if (!project.rows[0]) throw new QueryError("Project not found.", 404);
  const byMilestone = new Map<string, { status: string; weight: number }[]>();
  for (const t of tasks.rows) if (t.milestone_id != null) { const k = String(t.milestone_id); byMilestone.set(k, [...(byMilestone.get(k) ?? []), { status: String(t.status), weight: n(t.weight) }]); }
  const l = lifecycle.rows[0];
  return {
    project: toCard(project.rows[0]),
    service_status: String(l.service_status), completed_at: iso(l.completed_at as Date | null),
    manager: l.manager_id == null ? null : { id: String(l.manager_id), name: String(l.manager_name) },
    // null: nobody has said yet whether the product uses AI
    ai: l.uses_ai == null ? null : { uses_ai: Boolean(l.uses_ai), complexity: (l.ai_complexity as Complexity | null) ?? null, status: l.ai_status as AiStatus },
    // the demo this project was sold with, as the client accepted it
    accepted_demo: l.demo_id == null ? null : { demo_id: n(l.demo_id), title: String(l.accepted_title), url: String(l.accepted_url), commit: (l.accepted_commit as string | null) ?? null, repository: (l.accepted_repository as string | null) ?? null, accepted_at: iso(l.converted_at as Date)!, converted_by: (l.converted_by as string | null) ?? null },
    members: members.rows.map((m) => ({ id: String(m.id), name: String(m.name), email: String(m.email), can_edit: Boolean(m.can_edit), can_view_finance: Boolean(m.can_view_finance), joined_at: iso(m.joined_at as Date)! })),
    tasks: tasks.rows.map(({ assignee_name, ...t }) => ({
      ...t, id: n(t.id), project_id: n(t.project_id), milestone_id: t.milestone_id == null ? null : n(t.milestone_id),
      due_at: iso(t.due_at as Date | null), completed_at: iso(t.completed_at as Date | null), created_at: iso(t.created_at as Date)!, updated_at: iso(t.updated_at as Date)!,
      assignee_name: (assignee_name as string | null) ?? null, depends_on: ((t.depends_on ?? []) as (string | number)[]).map(Number),
    })),
    milestones: milestones.rows.map((m) => {
      const own = byMilestone.get(String(m.id)) ?? [];
      const w = taskWeights(own);
      return {
        ...m, id: n(m.id), project_id: n(m.project_id), due_date: (m.due_date as string | null) ?? null, created_at: iso(m.created_at as Date)!, updated_at: iso(m.updated_at as Date)!,
        task_count: own.length, done_count: own.filter((t) => t.status === "DONE").length, total_weight: w.total, done_weight: w.done, progress: w.progress,
      };
    }),
    demo_links: demoLinks,
    // metadata can hold contract figures or AI suggestion details: only what publicMetadata lets through leaves the server
    activity: activity.rows.map(({ actor_name, metadata, ...a }) => ({ ...a, metadata: publicMetadata(metadata), id: n(a.id), project_id: n(a.project_id), created_at: iso(a.created_at as Date)!, actor_name: (actor_name as string | null) ?? null })),
  };
}
/** What an activity entry may show: the client's name, the two ends of a status change, and that the AI did it. */
const publicMetadata = (m: unknown): { client?: string; from?: string; to?: string; automatic?: true } => {
  const { client, from, to, automatic } = (m ?? {}) as Record<string, unknown>;
  return { ...(typeof client === "string" ? { client } : {}), ...(typeof from === "string" && typeof to === "string" ? { from, to } : {}), ...(automatic === true ? { automatic } : {}) };
};
export type ProjectDetail = Awaited<ReturnType<typeof getProject>>;

/* ───────────────────────── dashboard ───────────────────────── */

const DUE_WINDOW_DAYS = 14;
const DUE_LIST = 20;
const MILESTONE_LIST = 10;

/**
 * Everything on the dashboard except the financial snapshot, in eight parallel statements.
 *  - Counts (summary, pills) are real totals; the lists are cut for display and say how many there are in all.
 *  - "Overdue" is the list filter's definition (listProjects `overdue=1`, see overdueSql), so tile and list agree.
 *  - Due tasks, my tasks and next milestones skip projects that are COMPLETED or CANCELLED: that work is not open.
 *  - Next milestones are the nearest ones not yet finished (no tasks, or some task not done), late ones first and marked.
 *  - Portfolio progress averages the projects that have tasks and are not cancelled, and says how many that is.
 */
export async function dashboardData(scope: Scope, now: Date = new Date()) {
  const today = adminToday(now);
  const sinceDay = addDays(today, -13);
  const horizon = new Date(now.getTime() + DUE_WINDOW_DAYS * 86_400_000).toISOString();

  const s = new Params(), w = new Params(), r = new Params(), d = new Params(), my = new Params(), m = new Params(), ac = new Params(), ad = new Params();
  const [summaryRows, weightRows, recent, due, mine, milestoneRows, feed, perDayRows] = await Promise.all([
    pool.query(`SELECT p.status, COUNT(*)::int AS n, (COUNT(*) FILTER (WHERE ${overdueSql(s, today)}))::int AS overdue FROM project p WHERE ${visibleSql(scope, s)} GROUP BY p.status`, s.values),
    pool.query(`SELECT p.status, SUM(t.weight)::int AS total_weight, (SUM(t.weight) FILTER (WHERE t.status = 'DONE'))::int AS done_weight
                  FROM project p JOIN project_task t ON t.project_id = p.id WHERE ${visibleSql(scope, w)} GROUP BY p.id, p.status`, w.values),
    pool.query(`SELECT ${CARD_COLUMNS} FROM ${CARD_FROM} WHERE ${visibleSql(scope, r)} ORDER BY p.updated_at DESC, p.id DESC LIMIT 8`, r.values),
    pool.query(`SELECT t.id, t.project_id, t.title, t.status, t.due_at, p.title AS project_title, COUNT(*) OVER()::int AS total
                  FROM project_task t JOIN project p ON p.id = t.project_id
                 WHERE ${visibleSql(scope, d)} AND p.status <> ALL(${d.add([...CLOSED_STATUSES])}::text[]) AND t.status <> 'DONE' AND t.due_at IS NOT NULL AND t.due_at < ${d.add(horizon)}::timestamptz
                 ORDER BY t.due_at ASC, t.id ASC LIMIT ${DUE_LIST}`, d.values),
    pool.query(`SELECT t.id, t.project_id, t.title, t.status, t.due_at, p.title AS project_title, COUNT(*) OVER()::int AS total
                  FROM project_task t JOIN project p ON p.id = t.project_id
                 WHERE ${visibleSql(scope, my)} AND p.status <> ALL(${my.add([...CLOSED_STATUSES])}::text[]) AND t.assignee_id = ${my.add(scope.userId)} AND t.status <> 'DONE'
                 ORDER BY t.due_at ASC NULLS LAST, t.id ASC LIMIT ${DUE_LIST}`, my.values),
    pool.query(`SELECT ms.id, ms.project_id, ms.title, to_char(ms.due_date, 'YYYY-MM-DD') AS due_date, p.title AS project_title,
                       COALESCE(SUM(t.weight), 0)::int AS total_weight, COALESCE(SUM(t.weight) FILTER (WHERE t.status = 'DONE'), 0)::int AS done_weight,
                       COUNT(t.id)::int AS task_count, (COUNT(t.id) FILTER (WHERE t.status = 'DONE'))::int AS done_count, COUNT(*) OVER()::int AS total
                  FROM project_milestone ms JOIN project p ON p.id = ms.project_id LEFT JOIN project_task t ON t.milestone_id = ms.id
                 WHERE ${visibleSql(scope, m)} AND p.status <> ALL(${m.add([...CLOSED_STATUSES])}::text[]) AND ms.due_date IS NOT NULL
                 GROUP BY ms.id, p.title
                HAVING COUNT(t.id) = 0 OR COUNT(t.id) FILTER (WHERE t.status <> 'DONE') > 0
                 ORDER BY ms.due_date ASC, ms.id ASC LIMIT ${MILESTONE_LIST}`, m.values),
    pool.query(`SELECT a.id, a.project_id, a.action, a.created_at, p.title AS project_title, u.name AS actor_name
                  FROM project_activity a JOIN project p ON p.id = a.project_id LEFT JOIN "user" u ON u.id = a.actor_id
                 WHERE ${visibleSql(scope, ac)} ORDER BY a.created_at DESC, a.id DESC LIMIT 10`, ac.values),
    pool.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, n FROM (SELECT (a.created_at AT TIME ZONE ${ad.add(ADMIN_TIME_ZONE)}::text)::date AS day, COUNT(*)::int AS n
                  FROM project_activity a JOIN project p ON p.id = a.project_id
                 WHERE ${visibleSql(scope, ad)} AND a.created_at >= (${ad.add(sinceDay)}::date)::timestamp AT TIME ZONE ${ad.add(ADMIN_TIME_ZONE)}::text
                 GROUP BY 1) d`, ad.values),
  ]);

  const byStatus = Object.fromEntries(STATUSES.map((st) => [st, 0])) as Record<(typeof STATUSES)[number], number>;
  let total = 0, overdue = 0;
  for (const row of summaryRows.rows) { total += n(row.n); overdue += n(row.overdue); if (row.status in byStatus) byStatus[row.status as keyof typeof byStatus] = n(row.n); }
  const portfolio = portfolioProgress(weightRows.rows.map((row) => ({ status: String(row.status), total_weight: n(row.total_weight), done_weight: n(row.done_weight) })));

  const task = (t: Row) => ({ id: n(t.id), project_id: n(t.project_id), title: String(t.title), status: String(t.status), due_at: iso(t.due_at as Date | null), project_title: String(t.project_title) });
  const perDay = new Map(perDayRows.rows.map((row) => [String(row.day), n(row.n)]));

  return {
    today,
    projects: recent.rows.map(toCard),
    total,
    summary: {
      total, active: byStatus.ACTIVE, completed: byStatus.COMPLETED, overdue,
      overall_progress: portfolio.value, progress_projects: portfolio.projects, byStatus,
    },
    dueTasks: due.rows.map(task), dueTasksTotal: due.rows.length ? n(due.rows[0].total) : 0,
    myTasks: mine.rows.map(task), myTasksTotal: mine.rows.length ? n(mine.rows[0].total) : 0,
    nextMilestones: milestoneRows.rows.map((ms) => {
      const progress = progressPercent(n(ms.done_weight), n(ms.total_weight));
      const state: MilestoneState = milestoneState({ due: String(ms.due_date), today, progress, doneWeight: n(ms.done_weight), totalWeight: n(ms.total_weight), taskCount: n(ms.task_count), doneCount: n(ms.done_count) });
      return {
        id: n(ms.id), project_id: n(ms.project_id), title: String(ms.title), due_date: String(ms.due_date), project_title: String(ms.project_title),
        task_count: n(ms.task_count), done_count: n(ms.done_count), total_weight: n(ms.total_weight), done_weight: n(ms.done_weight), progress, state,
      };
    }),
    nextMilestonesTotal: milestoneRows.rows.length ? n(milestoneRows.rows[0].total) : 0,
    recentActivity: feed.rows.map((a) => ({ id: n(a.id), project_id: n(a.project_id), action: String(a.action), created_at: iso(a.created_at as Date)!, project_title: String(a.project_title), actor_name: (a.actor_name as string | null) ?? null })),
    activityByDay: Array.from({ length: 14 }, (_, i) => { const day = addDays(sinceDay, i); return { day, count: perDay.get(day) ?? 0 }; }),
  };
}
export type DashboardCore = Awaited<ReturnType<typeof dashboardData>>;
