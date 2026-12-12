"use client";

import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Mail, MonitorSmartphone, Pencil, Phone, Plus, RotateCcw, Trash2, UserRound, X } from "lucide-react";
import { rise } from "@/components/admin/motion";
import { CredentialsBox } from "@/components/admin/credentials-box";

type Contact = { id: string; name: string; email: string; phone: string; title: string; company: string };
type Access = { clientId: string; email: string; name: string; grantedAt: string; lastLoginAt: string | null };
type Issued = { email: string; name: string; password: string | null };

async function portal<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Could not change portal access.");
  return data as T;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

async function call(path: string, init?: RequestInit) {
  const res = await fetch(path, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Could not save the contact.");
  return data.contacts as Contact[];
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

function ContactForm({ initial, busy, onSubmit, onCancel }: { initial?: Contact; busy: boolean; onSubmit: (v: Record<string, string>) => void; onCancel?: () => void }) {
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); onSubmit(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>); };
  return (
    <form className="gx-contact-form" onSubmit={submit}>
      <input name="name" defaultValue={initial?.name} placeholder="Full name" aria-label="Contact name" required maxLength={160} />
      <input name="email" type="email" defaultValue={initial?.email} placeholder="name@client.com" aria-label="Contact email" required maxLength={320} />
      <input name="phone" type="tel" defaultValue={initial?.phone} placeholder="Phone (optional)" aria-label="Contact phone" maxLength={40} />
      <input name="title" defaultValue={initial?.title} placeholder="Role, e.g. Marketing lead (optional)" aria-label="Contact role" maxLength={120} />
      <span className="ga-actions">
        {onCancel && <button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel}>Cancel</button>}
        <button className="ga-btn ga-btn-primary" disabled={busy}>{initial ? <>Save</> : <><Plus size={15} />Add contact</>}</button>
      </span>
    </form>
  );
}

/** A project's client contacts: any number of people, each with name, email, phone and role. */
export function ClientContacts({ id, canEdit }: { id: string; canEdit: boolean }) {
  const base = `/api/admin/projects/${id}/contacts`;
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const portalBase = `/api/admin/projects/${id}/portal`;
  const [access, setAccess] = useState<Access[]>([]);
  const [issued, setIssued] = useState<Issued | null>(null);

  useEffect(() => {
    let live = true;
    call(base).then((c) => { if (live) setContacts(c); }).catch((e: Error) => { if (live) setError(e.message); });
    portal<{ access: Access[] }>(portalBase).then((r) => { if (live) setAccess(r.access); }).catch(() => {});
    return () => { live = false; };
  }, [base, portalBase]);

  const accessFor = (email: string) => access.find((a) => a.email.toLowerCase() === email.toLowerCase());
  const portalRun = async (fn: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const grant = (c: Contact) => portalRun(async () => {
    const r = await portal<{ granted: Issued; access: Access[] }>(portalBase, { method: "POST", body: JSON.stringify({ contactId: c.id }) });
    setAccess(r.access); setIssued(r.granted);
  });
  const reset = (a: Access) => portalRun(async () => {
    if (!confirm(`Make a new client portal password for ${a.name}? Their current password stops working and they are signed out.`)) return;
    const r = await portal<{ reset: Issued }>(`${portalBase}/${a.clientId}`, { method: "PATCH", body: JSON.stringify({ resetPassword: true }) });
    setIssued(r.reset);
  });
  const revoke = (a: Access) => portalRun(async () => {
    if (!confirm(`Remove ${a.name}’s client portal access to this project?`)) return;
    const r = await portal<{ access: Access[] }>(`${portalBase}/${a.clientId}`, { method: "DELETE" });
    setAccess(r.access);
  });
  const loginUrl = typeof window === "undefined" ? "/en/client" : `${window.location.origin}/en/client`;

  const run = async (path: string, method: string, body?: unknown) => {
    setBusy(true); setError("");
    try { setContacts(await call(path, { method, body: body ? JSON.stringify(body) : undefined })); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  };

  return (
    <section className="gx-card gx-glass gx-rise gx-contacts" style={rise(1)}>
      <header className="gx-card-head">
        <span className="gx-card-icon"><UserRound size={16} /></span><h2>Client contacts</h2>
        {contacts && <span className="ga-count">{contacts.length}</span>}
        {canEdit && !adding && <button type="button" className="ga-btn ga-btn-ghost gx-push" onClick={() => { setAdding(true); setEditing(null); }}><Plus size={15} />Add contact</button>}
      </header>
      <p className="ga-small ga-muted gx-contacts-note">Their emails are approved automatically for the Gmail import of everyone assigned to this project. Give a contact client portal access to let them follow progress, the discussion and the activity log at /client.</p>
      {error && <p className="ga-error" role="alert">{error}</p>}
      {issued && (issued.password
        ? <CredentialsBox title={`Client portal login for ${issued.name}`} email={issued.email} password={issued.password} loginUrl={loginUrl}
            note="Send these to the client. Only a scrambled copy of the password is stored, so it can’t be shown again." onClose={() => setIssued(null)} />
        : <div className="ga-cred" role="status"><div className="ga-cred-head"><KeyRound size={16} aria-hidden="true" /><strong>{issued.name} can now see this project</strong>
            <button type="button" className="ga-icon-btn" onClick={() => setIssued(null)} aria-label="Dismiss"><X size={15} /></button></div>
            <p className="ga-muted">They already have a client portal login from another project, so they keep their current password. Use “New password” if they’ve lost it.</p></div>)}
      {adding && <ContactForm busy={busy} onCancel={() => setAdding(false)} onSubmit={async (v) => { if (await run(base, "POST", v)) setAdding(false); }} />}
      {contacts && !contacts.length && !adding && <p className="gx-empty-line">No client contacts yet.{canEdit ? " Add the people you work with at the client." : ""}</p>}
      <ul className="gx-contact-grid">
        {contacts?.map((c, i) => (
          <li key={c.id} className="gx-contact gx-rise" style={rise(i)}>
            {editing === c.id ? (
              <ContactForm initial={c} busy={busy} onCancel={() => setEditing(null)} onSubmit={async (v) => { if (await run(`${base}/${c.id}`, "PATCH", v)) setEditing(null); }} />
            ) : (
              <>
                <span className="gp-avatar gx-contact-avatar" aria-hidden="true">{initials(c.name)}</span>
                <span className="gx-contact-main">
                  <strong>{c.name}</strong>
                  {(c.title || c.company) && <small className="ga-muted">{[c.title, c.company].filter(Boolean).join(" · ")}</small>}
                  <a href={`mailto:${c.email}`} className="gx-contact-line"><Mail size={13} />{c.email}</a>
                  {c.phone && <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="gx-contact-line"><Phone size={13} />{c.phone}</a>}
                  <PortalLine access={accessFor(c.email)} canEdit={canEdit} busy={busy} onGrant={() => grant(c)} onReset={reset} onRevoke={revoke} />
                </span>
                {canEdit && (
                  <span className="gx-contact-actions">
                    <button type="button" className="gx-doc-btn" aria-label={`Edit ${c.name}`} onClick={() => { setEditing(c.id); setAdding(false); }}><Pencil size={15} /></button>
                    <button type="button" className="gx-doc-btn gx-doc-del" aria-label={`Delete ${c.name}`} disabled={busy}
                      onClick={() => { if (confirm(`Remove ${c.name} from this project's contacts? Their email stops being approved for the team's Gmail import.`)) run(`${base}/${c.id}`, "DELETE"); }}><Trash2 size={15} /></button>
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {!contacts && !error && <p className="ga-muted ga-small">Loading contacts…</p>}
    </section>
  );
}

/** A contact's client portal status, with the controls for project editors. */
function PortalLine({ access, canEdit, busy, onGrant, onReset, onRevoke }: {
  access?: Access; canEdit: boolean; busy: boolean; onGrant: () => void; onReset: (a: Access) => void; onRevoke: (a: Access) => void;
}) {
  if (!access) {
    return canEdit
      ? <button type="button" className="gx-portal-grant" disabled={busy} onClick={onGrant}><MonitorSmartphone size={13} />Give client portal access</button>
      : <small className="ga-muted gx-portal-line">No client portal access</small>;
  }
  return (
    <span className="gx-portal-line is-on">
      <MonitorSmartphone size={13} />
      <span>Client portal · {access.lastLoginAt ? `last signed in ${when(access.lastLoginAt)}` : "not signed in yet"}</span>
      {canEdit && <>
        <button type="button" className="gx-portal-mini" disabled={busy} onClick={() => onReset(access)}><RotateCcw size={12} />New password</button>
        <button type="button" className="gx-portal-mini is-danger" disabled={busy} onClick={() => onRevoke(access)}><X size={12} />Remove access</button>
      </>}
    </span>
  );
}
