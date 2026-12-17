"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Coins, Check, KeyRound, Pencil, Plug, RotateCcw, Trash2, UserPlus, Users } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import type { AdminMember } from "@/lib/admins";
import type { AppRole } from "@/lib/permissions";
import { api, CredentialsBox, jsonInit } from "@/components/admin/credentials-box";
import { canAssignRole, canManageRole, isAdminRole } from "@/lib/roles";
import { setUrlParams } from "@/components/admin/url-state";
import { PricesSettings } from "@/components/admin/ai/prices-settings";
import { IntegrationsSettings } from "@/components/admin/intelligence/integrations-settings";

type Me = { id: string; name: string; email: string; role?: AppRole };
type Tab = "members" | "password" | "integrations" | "prices";
const TABS: Tab[] = ["members", "password", "integrations", "prices"];

const ROLE_OPTIONS: { value: AppRole; label: string }[] = [
  { value: "MEMBER", label: "Member" }, { value: "PROJECT_MANAGER", label: "Project manager" }, { value: "FINANCE", label: "Finance" }, { value: "SALES", label: "Sales" },
  { value: "ADMIN", label: "Admin" }, { value: "OWNER", label: "Owner" },
];
const roleLabel = (r: AppRole) => ROLE_OPTIONS.find((o) => o.value === r)?.label ?? r;

const fmtDate = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

/** Settings: your own password, and the team of admins. */
export function SettingsPanel({ me }: { me: Me }) {
  // the tab lives in the URL (?tab=integrations is linked from the email settings page)
  const asked = useSearchParams().get("tab") as Tab | null;
  const tab: Tab = asked && TABS.includes(asked) ? asked : "members";
  const setTab = (t: Tab) => setUrlParams({ tab: t === "members" ? null : t }, "push");
  return (
    <section className="ga-pad">
      <div className="ga-head">
        <div>
          <h1>Settings</h1>
        </div>
      </div>
      <div className="ga-tabs ga-subtabs" role="tablist" aria-label="Settings">
        <button type="button" role="tab" aria-selected={tab === "members"} className={`ga-tab ${tab === "members" ? "is-on" : ""}`} onClick={() => setTab("members")}><Users size={14} />Members</button>
        <button type="button" role="tab" aria-selected={tab === "password"} className={`ga-tab ${tab === "password" ? "is-on" : ""}`} onClick={() => setTab("password")}><KeyRound size={14} />Change password</button>
        <button type="button" role="tab" aria-selected={tab === "integrations"} className={`ga-tab ${tab === "integrations" ? "is-on" : ""}`} onClick={() => setTab("integrations")}><Plug size={14} />Integrations</button>
        <button type="button" role="tab" aria-selected={tab === "prices"} className={`ga-tab ${tab === "prices" ? "is-on" : ""}`} onClick={() => setTab("prices")}><Coins size={14} />AI prices</button>
      </div>
      {tab === "members" ? <Members me={me} /> : tab === "password" ? <ChangePassword /> : tab === "prices" ? <PricesSettings /> : <IntegrationsSettings admin={isAdminRole(me.role ?? "MEMBER")} />}
    </section>
  );
}

export function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNote(null);
    if (next.length < 10) return setNote({ ok: false, text: "The new password must be at least 10 characters." });
    if (next !== confirm) return setNote({ ok: false, text: "The two new passwords don't match." });
    setBusy(true);
    const { error } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
    setBusy(false);
    if (error) return setNote({ ok: false, text: error.status === 429 ? "Too many attempts. Wait a minute and try again." : error.message?.toLowerCase().includes("password") ? "Your current password is wrong." : error.message || "Could not change the password." });
    setCurrent(""); setNext(""); setConfirm("");
    setNote({ ok: true, text: "Password changed. Other devices signed in with your account have been signed out." });
  };

  return (
    <form className="ga-card ga-form" onSubmit={submit}>
      <h2>Change your password</h2>
      <label><span>Current password</span><input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required /></label>
      <div className="ga-form-row">
        <label><span>New password</span><input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={10} required /></label>
        <label><span>Repeat new password</span><input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" minLength={10} required /></label>
      </div>
      <p className="ga-muted ga-small">At least 10 characters.</p>
      {note && <p className={note.ok ? "ga-note" : "ga-error"} role="status">{note.text}</p>}
      <div><button type="submit" className="ga-btn ga-btn-primary" disabled={busy}><KeyRound size={15} />{busy ? "Saving…" : "Change password"}</button></div>
    </form>
  );
}

function Members({ me }: { me: Me }) {
  const [members, setMembers] = useState<AdminMember[] | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AppRole>("MEMBER");
  const [busy, setBusy] = useState(false);
  const [cred, setCred] = useState<{ title: string; email: string; password: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [edit, setEdit] = useState<{ id: string; name: string; email: string } | null>(null);
  // the role ladder (lib/roles.ts): you manage only people below you and hand out only roles below yours (owners may add owners)
  const assignable = ROLE_OPTIONS.filter((o) => canAssignRole(me.role ?? "MEMBER", o.value));

  const load = useCallback(() => {
    api<{ members: AdminMember[] }>("/api/admin/members").then((b) => { setMembers(b.members); setError(""); }).catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const b = await api<{ member: AdminMember; password: string }>("/api/admin/members", jsonInit("POST", { name, email, role }));
      setCred({ title: `${b.member.name} can now sign in`, email: b.member.email, password: b.password });
      setName(""); setEmail(""); setRole("MEMBER");
      load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not add the admin."); }
    setBusy(false);
  };

  const reset = async (m: AdminMember) => {
    if (!window.confirm(`Give ${m.name} a new random password? Their current password stops working and they're signed out.`)) return;
    try {
      const b = await api<{ password: string }>(`/api/admin/members/${m.id}`, jsonInit("PATCH", { resetPassword: true }));
      setCred({ title: `New password for ${m.name}`, email: m.email, password: b.password });
    } catch (err) { setError(err instanceof Error ? err.message : "Could not reset the password."); }
  };

  const changeRole = async (m: AdminMember, next: AppRole) => {
    if (next === m.role) return;
    if (!window.confirm(`Change ${m.name} from ${roleLabel(m.role)} to ${roleLabel(next)}? It takes effect on their next page load.`)) return;
    setError(""); setNotice("");
    try {
      await api(`/api/admin/members/${m.id}`, jsonInit("PATCH", { role: next }));
      setNotice(`${m.name} is now ${roleLabel(next)}.`);
      load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not change the role."); }
  };

  const saveEdit = async (e: React.FormEvent, m: AdminMember) => {
    e.preventDefault();
    if (!edit) return;
    const email = edit.email.trim().toLowerCase();
    if (email !== m.email && !window.confirm(`${m.name} will sign in with ${email} from now on, with the same password. Continue?`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const saved = await api<{ name: string }>(`/api/admin/members/${m.id}`, jsonInit("PATCH", { name: edit.name, email }));
      setNotice(`${saved.name} is saved.`); setEdit(null);
      load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save the member."); }
    setBusy(false);
  };

  const remove = async (m: AdminMember) => {
    if (!window.confirm(`Remove ${m.name} (${m.email})? They will no longer be able to sign in.`)) return;
    try { await api(`/api/admin/members/${m.id}`, { method: "DELETE" }); load(); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not remove the admin."); }
  };

  const loginUrl = typeof window === "undefined" ? "/admin/login" : `${window.location.origin}/admin/login`;

  return (
    <div className="ga-stack">
      <form className="ga-card ga-form" onSubmit={add}>
        <h2>Add a new member</h2>
        <p className="ga-muted">Choose access level. New staff receive a random first password and should change it after signing in.</p>
        <div className="ga-form-row">
          <label><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} /></label>
          <label><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        </div>
        <label><span>Role</span><select value={role} onChange={(e) => setRole(e.target.value as AppRole)}>{assignable.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        <div><button type="submit" className="ga-btn ga-btn-primary" disabled={busy}><UserPlus size={15} />{busy ? "Adding…" : "Add member"}</button></div>
      </form>

      {cred && <CredentialsBox {...cred} loginUrl={loginUrl} onClose={() => setCred(null)} />}
      {error && <p className="ga-error" role="alert">{error}</p>}
      {notice && <p className="ga-note" role="status">{notice}</p>}

      <div className="ga-card">
        <h2>Members {members && <span className="ga-count">{members.length}</span>}</h2>
        {!members && !error && <p className="ga-muted">Loading…</p>}
        <ul className="ga-rows">
          {members?.map((m) => (
            edit?.id === m.id ? (
            <li key={m.id}>
              <form className="ga-form ga-member-edit" onSubmit={(e) => saveEdit(e, m)} aria-label={`Edit ${m.name}`}>
                <div className="ga-form-row">
                  <label><span>Name</span><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={120} required autoFocus /></label>
                  <label><span>Email</span><input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} maxLength={254} required /></label>
                </div>
                <div className="ga-row-actions">
                  <button type="submit" className="ga-btn ga-btn-primary" disabled={busy}><Check size={14} />Save</button>
                  <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEdit(null)}>Cancel</button>
                </div>
              </form>
            </li>) : (
            <li key={m.id}>
              <span className="ga-avatar" aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span>
              <span className="ga-row-main">
                <strong>{m.name}{m.id === me.id && <><span className="ga-pill">You</span> <Link href="/admin/settings/profile">Edit your name</Link></>}</strong>
                <span className="ga-muted">{m.email} · {roleLabel(m.role)} · added {fmtDate(m.createdAt)}</span>
              </span>
              {m.id !== me.id && canManageRole(me.role ?? "MEMBER", m.role) && (
                <span className="ga-row-actions">
                  <label className="ga-role-pick">
                    <select value={m.role} onChange={(e) => changeRole(m, e.target.value as AppRole)} aria-label={`Role for ${m.name}`}>
                      {assignable.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEdit({ id: m.id, name: m.name, email: m.email })} aria-label={`Edit ${m.name}`}><Pencil size={14} />Edit</button>
                  <button type="button" className="ga-btn ga-btn-ghost" onClick={() => reset(m)}><RotateCcw size={14} />New password</button>
                  <button type="button" className="ga-btn ga-btn-danger" onClick={() => remove(m)} aria-label={`Remove ${m.name}`}><Trash2 size={14} />Remove</button>
                </span>
              )}
            </li>)
          ))}
        </ul>
      </div>
    </div>
  );
}
