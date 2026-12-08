/**
 * Date formatting shared by the server render and the browser, so both print the same text
 * (a mismatch would break hydration). Timestamps use the workspace's time zone; DATE columns
 * arrive as UTC midnight and are shown in UTC so the day never shifts.
 */
export const ADMIN_TIME_ZONE = process.env.NEXT_PUBLIC_ADMIN_TIME_ZONE || "Africa/Cairo";

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: ADMIN_TIME_ZONE });
const dayUtc = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const stamp = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: ADMIN_TIME_ZONE });

const isDateOnly = (v: string) => /^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(v);

export const formatDate = (value: string | null | undefined) => (value ? (isDateOnly(value) ? dayUtc : day).format(new Date(value)) : "—");
export const formatStamp = (value: string) => stamp.format(new Date(value));

/** Whole days from today until the date (negative = in the past). */
export function daysUntil(value: string) {
  const target = new Date(value);
  const startOf = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((startOf(target) - startOf(new Date())) / 86_400_000);
}

export function dueLabel(value: string | null) {
  if (!value) return { text: "No date", tone: "muted" as const };
  const d = daysUntil(value);
  if (d < 0) return { text: `${-d}d overdue`, tone: "bad" as const };
  if (d === 0) return { text: "Today", tone: "warn" as const };
  if (d === 1) return { text: "Tomorrow", tone: "warn" as const };
  return { text: `In ${d} days`, tone: d <= 3 ? ("warn" as const) : ("ok" as const) };
}

/** "task.created" → "Task created" */
export const humanize = (action: string) => {
  const s = action.replace(/[._]+/g, " ").toLowerCase().trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
