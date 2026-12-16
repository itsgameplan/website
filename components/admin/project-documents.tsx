"use client";

import { useState, type FormEvent } from "react";
import { CalendarDays, Download, File, FileImage, FileSpreadsheet, FileText, Lock, Presentation, Trash2, Upload, UserPlus, UsersRound } from "lucide-react";
import type { AppUser } from "@/lib/permissions";
import { rise } from "@/components/admin/motion";
import { ErrorLine, api, json, useLoad, type Detail } from "@/components/admin/workspace-shared";
import { formatDate } from "@/lib/format";

export type ProjectDocument = { id: string; original_name: string; finance_only: boolean; byte_size: string; description: string | null; created_at: string; uploaded_by: string | null; can_delete: boolean; assignments: { userId: string; name: string; acknowledgedAt: string | null }[] };

function AssignmentForm({ projectId, documentId, members, onDone }: { projectId: string; documentId: string; members: Detail["members"]; onDone: () => void }) {
  const [error, setError] = useState("");
  return <form className="gp-inline" onSubmit={async (e) => { e.preventDefault(); const form = new FormData(e.currentTarget); try { await api(`/api/admin/projects/${projectId}/documents/${documentId}/assignments`, json("POST", { userIds: form.getAll("userId"), dueAt: form.get("dueAt") || null })); setError(""); onDone(); } catch (err) { setError((err as Error).message); } }}><select name="userId" aria-label="Assign document to members" multiple size={Math.min(4, Math.max(2, members.length))} required>{members.map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}</select><input name="dueAt" aria-label="Assignment due date" type="date" /><button className="ga-btn ga-btn-ghost">Assign</button><ErrorLine message={error} /></form>;
}

export const DOCUMENT_ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.png,.jpg,.jpeg,.webp";
const DOC_KINDS: { test: RegExp; Icon: typeof FileText; tone: string; label: string }[] = [
  { test: /\.pdf$/i, Icon: FileText, tone: "red", label: "PDF" },
  { test: /\.(xlsx?|csv)$/i, Icon: FileSpreadsheet, tone: "green", label: "Sheet" },
  { test: /\.(pptx?|key)$/i, Icon: Presentation, tone: "amber", label: "Slides" },
  { test: /\.(png|jpe?g|webp|gif)$/i, Icon: FileImage, tone: "violet", label: "Image" },
  { test: /\.(docx?|txt|rtf)$/i, Icon: FileText, tone: "blue", label: "Document" },
];
const docKind = (name: string) => DOC_KINDS.find((k) => k.test.test(name)) ?? { Icon: File, tone: "blue", label: "File" };
const fileSize = (bytes: string) => { const n = Number(bytes); return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`; };

export function Documents({ id, members, user }: { id: string; members: Detail["members"]; user: AppUser }) {
  const { data, error, reload } = useLoad<{ documents: ProjectDocument[] }>(`/api/admin/projects/${id}/documents`);
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false); const [assigning, setAssigning] = useState<string | null>(null);
  const upload = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setBusy(true); const element = e.currentTarget; const form = new FormData(element); try { await api(`/api/admin/projects/${id}/documents`, { method: "POST", body: form }); element.reset(); reload(); setMessage(""); } catch (err) { setMessage((err as Error).message); } finally { setBusy(false); } };
  const remove = async (d: ProjectDocument) => { if (!confirm(`Delete “${d.original_name}”? This can't be undone.`)) return; try { await api(`/api/admin/projects/${id}/documents/${d.id}`, { method: "DELETE" }); reload(); } catch (err) { setMessage((err as Error).message); } };
  const docs = data?.documents ?? [];
  return (
    <div className="gp-section gx-glass">
      <div className="gx-docs-head"><h2>Documents</h2><span className="ga-count">{docs.length}</span>
        <form className="gx-doc-upload" onSubmit={upload}>
          <input name="file" type="file" required accept={DOCUMENT_ACCEPT} aria-label="Document" />
          <input name="description" placeholder="Description (optional)" aria-label="Description" />
          <button className="ga-btn ga-btn-primary" disabled={busy}><Upload size={15} />{busy ? "Uploading…" : "Upload"}</button>
        </form>
      </div>
      <ErrorLine message={error || message} />
      {data && !docs.length && <p className="gx-empty-line">No documents yet. Upload the first one above.</p>}
      <div className="gx-doc-grid">
        {docs.map((d, i) => {
          const k = docKind(d.original_name);
          const mine = d.assignments.find((a) => a.userId === user.id && !a.acknowledgedAt);
          return (
            <article className={`gx-doc gx-tone-${k.tone} gx-rise`} style={rise(i)} key={d.id}>
              <a className="gx-doc-main" href={`/api/admin/projects/${id}/documents/${d.id}`} download title={`Download ${d.original_name}`}>
                <span className="gx-doc-icon"><k.Icon size={26} /><small>{k.label}</small></span>
                <strong className="gx-doc-title">{d.original_name}</strong>
                {d.finance_only && <span className="gx-doc-finance" title="Only people with access to this project's finance can see it"><Lock size={11} aria-hidden="true" />Finance only</span>}
                {d.description && <span className="gx-doc-desc">{d.description}</span>}
                <span className="gx-doc-meta"><CalendarDays size={12} />{formatDate(d.created_at)}<span aria-hidden="true">·</span>{fileSize(d.byte_size)}</span>
              </a>
              <div className="gx-doc-actions">
                {!d.finance_only && d.assignments.length > 0 && <span className="gx-doc-assigned" title={d.assignments.map((a) => a.name + (a.acknowledgedAt ? " ✓" : "")).join(", ")}><UsersRound size={13} />{d.assignments.length}</span>}
                {mine && !d.finance_only && <button type="button" className="ga-link-btn" onClick={async () => { try { await api(`/api/admin/projects/${id}/documents/${d.id}/assignments`, { method: "PATCH" }); reload(); } catch (err) { setMessage((err as Error).message); } }}>Acknowledge</button>}
                {!d.finance_only && <button type="button" className="gx-doc-btn" aria-label={`Assign ${d.original_name}`} aria-expanded={assigning === d.id} onClick={() => setAssigning(assigning === d.id ? null : d.id)}><UserPlus size={15} /></button>}
                <a className="gx-doc-btn" href={`/api/admin/projects/${id}/documents/${d.id}`} download aria-label={`Download ${d.original_name}`}><Download size={15} /></a>
                {d.can_delete && <button type="button" className="gx-doc-btn gx-doc-del" aria-label={`Delete ${d.original_name}`} onClick={() => remove(d)}><Trash2 size={15} /></button>}
              </div>
              {assigning === d.id && !d.finance_only && <div className="gx-doc-assign"><AssignmentForm projectId={id} documentId={d.id} members={members} onDone={() => { setAssigning(null); reload(); }} /></div>}
            </article>
          );
        })}
      </div>
    </div>
  );
}
