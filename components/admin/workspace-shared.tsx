"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import type { AppUser } from "@/lib/permissions";
import type { BoardTask } from "@/components/admin/task-board";
import { dueLabel } from "@/lib/format";
import { DELIVERY_STATUSES } from "@/lib/project-lifecycle";
import type { AiStatus, Complexity } from "@/lib/telemetry/classification";

/** Types, data loading and small pieces shared by the workspace screens (dashboard, projects, project detail, finance). */

export type Project = { folder_id?: number | null; id: number; title: string; slug: string; icon: string; client_name: string; description: string; status: string; priority: string; start_date?: string | null; due_date: string | null; staging_url: string | null; production_url: string | null; progress: number | null; task_count: number; done_count?: number; team: { id: string; name: string; can_edit?: boolean }[] };
export type Detail = { project: Project; service_status: string; completed_at: string | null; ai: { uses_ai: boolean; complexity: Complexity | null; status: AiStatus } | null; manager: { id: string; name: string } | null; accepted_demo: { demo_id: number; title: string; url: string; commit: string | null; repository: string | null; accepted_at: string; converted_by: string | null } | null; demo_links: number; members: { id: string; name: string; email: string; can_view_finance: boolean; can_edit: boolean }[]; tasks: BoardTask[]; milestones: { id: number; title: string; description?: string; due_date?: string | null; task_count: number; done_count: number }[]; activity: { id: number; action: string; actor_name: string | null; created_at: string; metadata?: unknown }[] };
export type Money = Record<string, string | number> & { currency: string };
export type Finance = { rows: (Money & { project_id: number; title: string; client_name: string })[]; totalsByCurrency: Money[]; monthlyTrend: { currency: string; billing_month: string; collected_minor: string }[]; collectedInRangeByCurrency: { currency: string; collected_minor: string }[] };

export const STATUSES: readonly string[] = DELIVERY_STATUSES;

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: "no-store", ...init });
  const data = await res.json().catch(() => null); // a proxy's error page is not JSON
  if (!res.ok || data === null) throw new Error(res.status === 401 ? "You are signed out. Sign in again, then repeat this." : data?.error || "The server did not answer properly. Try again in a moment.");
  return data as T;
}
export const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const money = (value: unknown, currency = "EGP") => { const minor = BigInt(String(value ?? 0)); const abs = minor < BigInt(0) ? -minor : minor; return `${minor < BigInt(0) ? "−" : ""}${(abs / BigInt(100)).toLocaleString("en-US")}.${String(abs % BigInt(100)).padStart(2, "0")} ${currency}`; };
export const major = (value: unknown) => Number(BigInt(String(value ?? 0))) / 100;
export const moneyFmt = (currency: string) => (n: number) => `${Math.round(n).toLocaleString("en-US")} ${currency}`;
export const canFinance = (user: AppUser) => ["OWNER", "ADMIN", "FINANCE"].includes(user.role);
export const canCreate = (user: AppUser) => ["OWNER", "ADMIN", "PROJECT_MANAGER"].includes(user.role);
export const site = (url: string | null, label: string) => url ? <a className="ga-btn ga-btn-ghost gx-chip-btn" href={url} target="_blank" rel="noopener noreferrer">{label}<ArrowUpRight size={13} /></a> : <span className="ga-muted ga-small">{label} unavailable</span>;
export const initials = (name: string) => name.split(/\s+/).map((word) => word[0]).slice(0, 2).join("").toUpperCase();
export const statusLabel = (s: string) => s.replaceAll("_", " ").toLowerCase();

/**
 * Loads JSON from an API route. With `initial` (rendered on the server for this same path) the first
 * fetch is skipped; later path changes refetch while the previous data stays on screen.
 */
export function useLoad<T>(path: string, initial?: T) {
  const [data, setData] = useState<T | null>(initial ?? null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(initial === undefined);
  const loaded = useRef<string | null>(initial === undefined ? null : path);
  // a reload asked for just before the path changed must not overwrite what the new path loaded
  const reload = useCallback(() => { setLoading(true); api<T>(path).then((v) => { if (loaded.current === path) { setData(v); setError(""); } }).catch((err) => { if (loaded.current === path) setError(err.message); }).finally(() => setLoading(false)); }, [path]);
  useEffect(() => {
    if (loaded.current === path) return;
    loaded.current = path;
    let active = true;
    queueMicrotask(() => { if (active) { setLoading(true); setError(""); } });
    api<T>(path).then((value) => { if (active) setData(value); }).catch((err) => { if (active) setError(err.message); }).finally(() => { if (active) setLoading(false); });
    // forget the path on cleanup, so the effect's second run in dev (StrictMode) loads again instead of dropping the result
    return () => { active = false; if (loaded.current === path) loaded.current = null; };
  }, [path]);
  return { data, error, loading, reload };
}

export function Head({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return <header className="ga-head gx-rise"><div><h1>{title}</h1></div>{action}</header>;
}
export function ErrorLine({ message }: { message: string }) { return message ? <p role="alert" className="ga-error">{message}</p> : null; }
export function Status({ value }: { value: string }) { return <span className={`gx-status gx-status-${value.toLowerCase()}`}>{statusLabel(value)}</span>; }
export function Due({ value }: { value: string | null }) { const d = dueLabel(value); return <span className={`gx-due gx-due-${d.tone}`} suppressHydrationWarning>{d.text}</span>; }
export function Team({ team }: { team: { id: string; name: string }[] }) {
  return <span className="gx-team">{team.slice(0, 4).map((m) => <span className="gp-avatar" title={m.name} key={m.id}>{initials(m.name)}</span>)}{team.length > 4 && <span className="gp-avatar gx-more">+{team.length - 4}</span>}</span>;
}
export function Bar({ value, tone = "amber" }: { value: number; tone?: string }) {
  return <span className={`gx-bar gx-bar-${tone}`}><span style={{ ["--w" as string]: `${Math.max(0, Math.min(100, value))}%` }} /></span>;
}
