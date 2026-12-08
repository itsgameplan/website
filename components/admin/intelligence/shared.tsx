"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CircleOff, TriangleAlert } from "lucide-react";
import { formatDate, formatStamp } from "@/lib/format";

/**
 * Shared client helpers for the Project Intelligence screens: one fetch wrapper that keeps the
 * server's {error} message and status, a loader hook that tells "feature off" (404 "… is not enabled.")
 * apart from real errors, and a few small presentational pieces reused by every panel.
 */

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: "no-store", credentials: "same-origin", ...init });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError((data && typeof data.error === "string" && data.error) || `Request failed (${res.status}).`, res.status);
  return data as T;
}

/** Same-origin JSON write. */
export const send = (method: string, body?: unknown): RequestInit => ({
  method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

/** The master flag (or a sub-flag) is off: the API answers 404 "<feature> is not enabled." */
export const isOff = (e: unknown) => e instanceof ApiError && e.status === 404 && /not enabled/i.test(e.message);

type LoadState<T> = { key: string; data?: T; error?: string; status?: number; off?: boolean };

/**
 * Loads JSON from `path` (null = don't load). Keeps the previous data on screen while a reload runs.
 * `off` is true when the feature is disabled server side.
 */
export function useApi<T>(path: string | null) {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<LoadState<T> | null>(null);
  const key = path ? `${path}#${nonce}` : null;
  useEffect(() => {
    if (!path || !key) return;
    let live = true;
    call<T>(path)
      .then((data) => { if (live) setState({ key, data }); })
      .catch((e: unknown) => {
        if (!live) return;
        setState((prev) => ({ key, data: isOff(e) ? undefined : prev?.data, error: e instanceof Error ? e.message : "Request failed.", status: e instanceof ApiError ? e.status : 0, off: isOff(e) }));
      });
    return () => { live = false; };
  }, [path, key]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const current = state && state.key === key ? state : null;
  return {
    data: state?.data ?? null,
    error: current?.error ?? "",
    status: current?.status ?? 0,
    off: Boolean(current?.off),
    loading: key !== null && !current,
    reload,
  };
}

/** Polls `fn` every `ms` while `active`. */
export function usePoll(active: boolean, ms: number, fn: () => void) {
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(fn, ms);
    return () => window.clearInterval(t);
  }, [active, ms, fn]);
}

/* ───────────── formatting ───────────── */

export const when = (iso: string | null | undefined) => (iso ? formatStamp(iso) : "—");
export const day = (iso: string | null | undefined) => formatDate(iso ?? null);

/** "3h ago", "2d ago"; past a week the date. */
export function ago(iso: string | null | undefined) {
  if (!iso) return "never";
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)}h ago`;
  if (mins < 7 * 24 * 60) return `${Math.round(mins / 1440)}d ago`;
  return formatDate(iso);
}

export const label = (v: string) => v.replaceAll("_", " ").toLowerCase();
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const bytes = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
export const usd = (n: number) => `$${n.toFixed(n < 10 ? 2 : 0)}`;

/* ───────────── small UI ───────────── */

export function ErrorNote({ message }: { message: string }) {
  return message ? <p role="alert" className="ga-error gi-error"><TriangleAlert size={15} aria-hidden="true" />{message}</p> : null;
}

export function OkNote({ message }: { message: string }) {
  return message ? <p role="status" className="ga-note gi-ok">{message}</p> : null;
}

/** Calm "feature not enabled" state for full pages and tabs. */
export function NotEnabled({ title = "Project Intelligence is not enabled", children }: { title?: string; children?: ReactNode }) {
  return (
    <div className="ga-empty gi-off" role="status">
      <CircleOff size={26} aria-hidden="true" />
      <p><strong>{title}</strong></p>
      <p className="ga-small">{children ?? "An administrator can turn it on for this workspace. Nothing here runs until then."}</p>
    </div>
  );
}

export function Empty({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <div className="ga-empty gi-empty">{icon}<p>{children}</p></div>;
}

/** Skeleton rows consistent with PanelSkeleton (gx-sk). */
export function Rows({ count = 3, tall = false }: { count?: number; tall?: boolean }) {
  return (
    <div className="gi-sk" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => <span key={i} className={`gx-sk ${tall ? "gi-sk-tall" : "gi-sk-row"}`} />)}
    </div>
  );
}

export function Tag({ tone = "muted", children, title }: { tone?: "muted" | "amber" | "green" | "red" | "blue" | "violet"; children: ReactNode; title?: string }) {
  return <span className={`gi-tag gi-tag-${tone}`} title={title}>{children}</span>;
}

/** Tone for a suggestion / connection / link status. */
export function toneOf(status: string): "muted" | "amber" | "green" | "red" | "blue" | "violet" {
  if (["ACTIVE", "APPLIED", "CONFIRMED", "COMPLETED", "SUCCEEDED", "ASSIGNED"].includes(status)) return "green";
  if (["PENDING", "SUGGESTED", "RUNNING", "QUEUED", "EXECUTING", "APPROVED", "CANCEL_REQUESTED"].includes(status)) return "amber";
  if (["NEEDS_RECONNECT", "ERROR", "FAILED", "REVOKED", "DEAD", "REJECTED", "URGENT", "HIGH"].includes(status)) return "red";
  if (["UNASSIGNED", "MEDIUM", "NORMAL"].includes(status)) return "blue";
  return "muted";
}
