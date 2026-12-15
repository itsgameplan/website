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

/** "YYYY-MM-DD" of a moment as the workspace's calendar shows it (the one clock for "today", overdue and due dates). */
export function dayInZone(at: Date, zone: string = ADMIN_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: zone }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
/** Today in the workspace time zone. DATE columns are compared with this, never with the server's local or UTC date. */
export const adminToday = (now: Date = new Date()) => dayInZone(now);

/** Whole days from one "YYYY-MM-DD" to another (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
/** A "YYYY-MM-DD" day plus n days. */
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The calendar day of a DATE value ("YYYY-MM-DD" or its UTC-midnight timestamp) or of a moment (as the workspace sees it). */
const dayKey = (value: string) => (isDateOnly(value) ? value.slice(0, 10) : dayInZone(new Date(value)));

/** Whole calendar days from today until the date (negative = in the past). */
export function daysUntil(value: string, now: Date = new Date()) {
  return daysBetween(dayInZone(now), dayKey(value));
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
