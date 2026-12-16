"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, FolderKanban, X } from "lucide-react";
import type { ConversionOptions } from "@/lib/demo-conversion";
import { api, jsonInit } from "@/components/admin/credentials-box";

/** Turns a won demo into a project, in a side panel. A native dialog: focus moves in, Escape closes, focus goes back to the button. */
export function ConvertDemo({ demoId, title, onClose }: { demoId: number; title: string; onClose: () => void }) {
  const path = `/api/admin/demos/${demoId}/convert`;
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<ConversionOptions | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  useEffect(() => {
    let live = true;
    api<ConversionOptions>(path).then((o) => { if (live) setOptions(o); }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [path]);
  const close = () => dialog.current?.close();
  return (
    <dialog ref={dialog} className="gi-drawer" aria-labelledby="convert-title" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
      <div className="gi-drawer-inner">
        <header className="gi-drawer-head">
          <div>
            <h2 id="convert-title">Convert to project</h2>
            <p className="ga-muted">{options?.demo.title ?? title}</p>
            {options && <a className="ga-demo-link" href={options.demo.url} target="_blank" rel="noreferrer">{options.demo.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}<ExternalLink size={13} aria-hidden="true" /></a>}
          </div>
          <button type="button" className="ga-icon-btn" onClick={close} disabled={busy} aria-label="Close"><X size={16} /></button>
        </header>
        {error && <p className="ga-error" role="alert">{error}</p>}
        {!options && !error && <p className="ga-muted" role="status">Loading…</p>}
        {options && (options.projectId != null
          ? <>
            <p role="status">This demo is already a project.</p>
            <div className="ga-actions"><Link className="ga-btn ga-btn-primary" href={`/admin/projects/${options.projectId}`}>Open project</Link></div>
          </>
          : <ConvertForm path={path} options={options} busy={busy} setBusy={setBusy} onCancel={close} />)}
      </div>
    </dialog>
  );
}

function ConvertForm({ path, options, busy, setBusy, onCancel }: { path: string; options: ConversionOptions; busy: boolean; setBusy: (busy: boolean) => void; onCancel: () => void }) {
  const router = useRouter();
  const sending = useRef(false);
  const [error, setError] = useState("");
  const [folder, setFolder] = useState(""); // "" = none, "new" = the typed name, otherwise a folder id
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [member, setMember] = useState(""); // chosen in the list, not added yet: arrow keys pass through every name
  const [contact, setContact] = useState({ name: "", email: "" });
  const hasContact = Boolean(contact.name.trim() || contact.email.trim());

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;
    const { folderChoice, ...values } = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (values.startDate && values.dueDate && values.dueDate < values.startDate) return setError("The delivery date can't be before the start date.");
    sending.current = true; setBusy(true); setError("");
    try {
      const { projectId } = await api<{ projectId: number; created: boolean }>(path, jsonInit("POST", {
        ...values, memberIds: member ? [...memberIds, member] : memberIds, ...(folderChoice && folderChoice !== "new" ? { folderId: folderChoice } : {}),
      }));
      router.push(`/admin/projects/${projectId}`); // stays busy until the page changes
    } catch (err) { setError((err as Error).message); sending.current = false; setBusy(false); }
  }

  return (
    <form className="ga-form" onSubmit={submit}>
      {options.linkedProjects.length > 0 && <p className="ga-muted ga-small"><FolderKanban size={13} aria-hidden="true" /> Already shown on {options.linkedProjects.join(", ")}. Converting makes a separate project.</p>}
      <label><span>Project name</span><input name="title" required maxLength={160} defaultValue={options.demo.title} autoFocus /></label>
      <label><span>Client or company</span><input name="clientName" required maxLength={160} list="convert-clients" autoComplete="off" /></label>
      <datalist id="convert-clients">{options.clients.map((c) => <option key={c} value={c} />)}</datalist>
      <label><span>Project folder</span>
        <select name="folderChoice" value={folder} onChange={(e) => setFolder(e.target.value)}>
          <option value="">No folder</option>
          {options.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          <option value="new">+ New folder…</option>
        </select>
      </label>
      {folder === "new" && <label><span>New folder name</span><input name="newFolderName" required maxLength={80} /></label>}
      <label><span>Project manager</span>
        <select name="managerId" defaultValue=""><option value="">Not decided yet</option>{options.staff.filter((s) => s.canManage).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </label>

      {/* a field that fails validation inside a closed section can't be shown by the browser, so open it first */}
      <details className="gi-disclose" onInvalidCapture={(e) => { e.currentTarget.open = true; }}>
        <summary>More details</summary>
        <div className="ga-form">
          <div className="gx-signed-row">
          <label><span>Team members</span>
            <select value={member} onChange={(e) => setMember(e.target.value)}>
              <option value="">Add a member</option>
              {options.staff.filter((s) => !memberIds.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <button type="button" className="ga-btn ga-btn-ghost" disabled={!member} onClick={() => { setMemberIds((ids) => [...ids, member]); setMember(""); }}>Add</button>
          </div>
          {memberIds.length > 0 && <div className="gp-chips">{memberIds.map((id) => {
            const name = options.staff.find((s) => s.id === id)?.name ?? id;
            return <button type="button" className="gp-pill" key={id} aria-label={`Remove ${name}`} onClick={() => setMemberIds((ids) => ids.filter((m) => m !== id))}>{name} ×</button>;
          })}</div>}
          <label><span>Description</span><textarea name="description" rows={3} maxLength={5000} defaultValue={options.demo.description ?? ""} /></label>
          <div className="ga-form-row">
            <label><span>Expected start</span><input name="startDate" type="date" /></label>
            <label><span>Expected delivery</span><input name="dueDate" type="date" /></label>
          </div>
          {options.guests.length > 0 && <label><span>Client contact from this demo&apos;s guests</span>
            <select value={options.guests.findIndex((g) => g.name === contact.name && g.email === contact.email)} onChange={(e) => { const g = options.guests[Number(e.target.value)]; setContact(g ? { name: g.name, email: g.email } : { name: "", email: "" }); }}>
              <option value={-1}>Choose a guest</option>
              {options.guests.map((g, i) => <option key={g.email} value={i}>{g.name} · {g.email}</option>)}
            </select>
          </label>}
          <div className="ga-form-row">
            <label><span>Contact name</span><input name="contactName" maxLength={160} required={hasContact} value={contact.name} onChange={(e) => setContact((c) => ({ ...c, name: e.target.value }))} /></label>
            <label><span>Contact email</span><input name="contactEmail" type="email" maxLength={320} required={hasContact} value={contact.email} onChange={(e) => setContact((c) => ({ ...c, email: e.target.value }))} /></label>
          </div>
          <p className="ga-muted ga-small">Demo guests do not get access to the project. Saving a contact gives no access either.</p>
        </div>
      </details>

      {error && <p className="ga-error" role="alert">{error}</p>}
      <div className="ga-actions">
        <button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Creating…" : "Create project"}</button>
        <button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
