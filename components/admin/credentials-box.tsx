"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, X } from "lucide-react";

/** Shows a freshly generated login once, with a one-click copy of the whole invite. */
export function CredentialsBox({ title, email, password, loginUrl, note, onClose }: {
  title: string; email: string; password: string; loginUrl: string; note?: string; onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const text = `Sign in at ${loginUrl}\nEmail: ${email}\nPassword: ${password}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked: the text is still selectable */ }
  };
  return (
    <div className="ga-cred" role="status">
      <div className="ga-cred-head">
        <KeyRound size={16} aria-hidden="true" />
        <strong>{title}</strong>
        <button type="button" className="ga-icon-btn" onClick={onClose} aria-label="Dismiss"><X size={15} /></button>
      </div>
      <dl>
        <div><dt>Sign in at</dt><dd><a href={loginUrl} target="_blank" rel="noreferrer">{loginUrl}</a></dd></div>
        <div><dt>Email</dt><dd>{email}</dd></div>
        <div><dt>Password</dt><dd><code>{password}</code></dd></div>
      </dl>
      <p className="ga-muted">{note ?? "Copy this now: only a scrambled copy of the password is stored, so it can't be shown again."}</p>
      <button type="button" className="ga-btn ga-btn-primary" onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "Copied" : "Copy login details"}</button>
    </div>
  );
}

/** fetch → JSON, throwing the API's own error message */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body = await res.json().catch(() => null);
  if (res.status === 401) { window.location.assign("/admin/login"); throw new Error("Signed out."); }
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const jsonInit = (method: string, data: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
