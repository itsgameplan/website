/** Query helpers for the Projects list, shared by the server render and the client panel (no server-only code). */

import { DELIVERY_STATUSES } from "@/lib/project-lifecycle";

/** The Projects page's first request: the server renders it, the client panel starts from it. */
export const PROJECTS_FIRST_QUERY = { search: "", status: "", sort: "updated", memberId: "", dueFrom: "", dueTo: "", page: "1", pageSize: "20" };

export const PROJECT_STATUSES = DELIVERY_STATUSES;
export const PROJECT_SORTS = ["updated", "due", "title", "status"] as const;
export const PROJECTS_PAGE_SIZE = 20;

/** Everything the Projects list can be filtered by. Empty string = not set. */
export type ProjectFilters = { search: string; status: string; sort: string; memberId: string; dueFrom: string; dueTo: string; folder: string; overdue: boolean; view: "cards" | "list"; page: number };
export const NO_PROJECT_FILTERS: ProjectFilters = { search: "", status: "", sort: "updated", memberId: "", dueFrom: "", dueTo: "", folder: "", overdue: false, view: "cards", page: 1 };

const day = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "");
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/** The address's query string (page `searchParams`, or the browser's) → a clean filter state; anything invalid falls back to the default. */
export function parseProjectsQuery(query: Record<string, string | string[] | undefined> = {}): ProjectFilters {
  const status = first(query.status), sort = first(query.sort), folder = first(query.folder), memberId = first(query.memberId).slice(0, 255), page = Number(first(query.page));
  return {
    search: first(query.search).slice(0, 160),
    status: (PROJECT_STATUSES as readonly string[]).includes(status) ? status : "",
    sort: (PROJECT_SORTS as readonly string[]).includes(sort) ? sort : "updated",
    memberId,
    dueFrom: day(first(query.dueFrom)), dueTo: day(first(query.dueTo)),
    folder: folder === "none" || /^[1-9]\d*$/.test(folder) ? folder : "",
    overdue: first(query.overdue) === "1",
    view: first(query.view) === "list" ? "list" : "cards",
    page: Number.isInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
  };
}
/** Whether anything narrows the list (the folder choice and the view do not count: they are navigation). */
export const hasProjectFilters = (f: ProjectFilters) => Boolean(f.search.trim() || f.status || f.memberId || f.dueFrom || f.dueTo || f.overdue);

/** The filter state → the address's query string values (defaults are left out so a plain view keeps a clean address). */
export function projectsUrlParams(f: ProjectFilters): Record<string, string | null> {
  return {
    search: f.search || null, status: f.status || null, sort: f.sort === "updated" ? null : f.sort, memberId: f.memberId || null,
    dueFrom: f.dueFrom || null, dueTo: f.dueTo || null, folder: f.folder || null, overdue: f.overdue ? "1" : null,
    view: f.view === "list" ? "list" : null, page: f.page > 1 ? String(f.page) : null,
  };
}
/** The filter state → the request to /api/admin/projects. `grouped`: folders show as cards, so only unfiled projects are listed. */
export function projectsApiQuery(f: ProjectFilters, grouped: boolean) {
  const query = new URLSearchParams({ ...PROJECTS_FIRST_QUERY, search: f.search.trim(), status: f.status, sort: f.sort, memberId: f.memberId, dueFrom: f.dueFrom, dueTo: f.dueTo, folder: grouped ? "none" : f.folder, page: String(f.page) });
  if (f.overdue) query.set("overdue", "1");
  return query;
}
/** "All projects" with nothing filtered and folders in use: folders show as cards and the list holds only the unfiled projects. */
export const isGroupedView = (f: ProjectFilters, foldersInUse: boolean) => f.folder === "" && !hasProjectFilters(f) && foldersInUse;
/** The last page that exists for `total` results (at least 1). */
export const lastPage = (total: number, pageSize = PROJECTS_PAGE_SIZE) => Math.max(1, Math.ceil(total / pageSize));
