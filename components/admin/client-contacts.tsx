"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Mail, Pencil, Phone, Plus, Trash2, UserRound } from "lucide-react";
import { rise } from "@/components/admin/motion";

type Contact = { id: string; name: string; email: string; phone: string; title: string; company: string };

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

  useEffect(() => {
    let live = true;
    call(base).then((c) => { if (live) setContacts(c); }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [base]);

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
      <p className="ga-small ga-muted gx-contacts-note">Their emails are approved automatically for the Gmail import of everyone assigned to this project.</p>
      {error && <p className="ga-error" role="alert">{error}</p>}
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
