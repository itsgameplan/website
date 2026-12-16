import { SUGGESTION_STATUSES, SUGGESTION_TYPES } from "@/lib/intelligence/types";

/** The Intelligence page's state as it is kept in the URL. Anything missing or invalid reads as the default. */
export const TAB_IDS = ["overview", "pending", "unassigned", "automatic", "scope", "duplicates", "decisions", "follow_ups", "risks"] as const;
export type Tab = (typeof TAB_IDS)[number];
export const INBOX_MODES = ["NEEDS", "ASSIGNED", "IGNORED", "ALL"] as const;
export type InboxMode = (typeof INBOX_MODES)[number];

type Query = { get(name: string): string | null };
const oneOf = <T extends string>(list: readonly T[], value: string | null) => list.find((x) => x === value);

export function readFilters(q: Query) {
  const tab = oneOf(TAB_IDS, q.get("tab")) ?? "overview";
  const project = q.get("project") ?? "", page = q.get("page") ?? "";
  return {
    tab,
    projectId: /^[1-9]\d{0,18}$/.test(project) ? project : "",
    type: oneOf(SUGGESTION_TYPES, q.get("type")) ?? "",
    // Pending is a status of its own, so the status filter doesn't apply there
    status: tab === "pending" ? "" : oneOf(SUGGESTION_STATUSES, q.get("status")) ?? "",
    show: oneOf(INBOX_MODES, q.get("show")) ?? "NEEDS",
    page: /^[1-9]\d{0,3}$/.test(page) ? Number(page) : 1,
  };
}

/** A tab change keeps the filters; the page number belongs to the list it was in. */
export const tabChange = (tab: Tab) => ({ tab: tab === "overview" ? null : tab, page: null });
/** A filter change starts at the first page again. */
export const filterChange = (changes: { project?: string; type?: string; status?: string; show?: string }) => ({ ...changes, page: null });
