"use client";

import { useState } from "react";
import Link from "next/link";
import { FolderPlus } from "lucide-react";
import { call, send } from "@/components/admin/intelligence/shared";
import { useProjectOptions } from "@/components/admin/intelligence/thread-drawer";

/** Files a website message under a project, so the AI can turn it into suggested work there. */
export function AddToProject({ messageId, projects: filed, onDone }: { messageId: number; projects: { id: string; title: string }[]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ga-file-project">
      {filed.length > 0 && <p className="ga-small ga-muted">Filed under {filed.map((p, i) => <span key={p.id}>{i > 0 && ", "}<Link href={`/admin/projects/${p.id}?tab=intelligence`}>{p.title}</Link></span>)}</p>}
      {open ? <Picker messageId={messageId} filed={filed} onClose={() => setOpen(false)} onDone={onDone} /> : <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setOpen(true)}><FolderPlus size={15} />Add to a project</button>}
    </div>
  );
}

function Picker({ messageId, filed, onClose, onDone }: { messageId: number; filed: { id: string }[]; onClose: () => void; onDone: () => void }) {
  const { projects, error: loadError } = useProjectOptions();
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const add = async () => {
    setBusy(true); setNote(null);
    try {
      const r = await call<{ added: boolean; reading: boolean }>(`/api/messages/${messageId}/project`, send("POST", { projectId }));
      setNote({ ok: true, text: !r.added ? "It was already filed there." : r.reading ? "Filed. The AI reads it now; suggestions appear in the project's Intelligence tab." : "Filed. The AI is switched off at the moment, so it will be read later." });
      if (r.added) onDone();
    } catch (e) { setNote({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  };
  return (
    <div className="gi-mini-form">
      <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} disabled={busy}>
        <option value="">{projects ? "Choose a project" : loadError ? "Projects could not be loaded" : "Loading…"}</option>
        {projects?.filter((p) => !filed.some((f) => f.id === String(p.id))).map((p) => <option key={p.id} value={String(p.id)}>{p.title}</option>)}
      </select>
      <button type="button" className="ga-btn ga-btn-primary" onClick={add} disabled={busy || !projectId}>{busy ? "Adding…" : "Add"}</button>
      <button type="button" className="ga-btn ga-btn-ghost" onClick={onClose}>Close</button>
      {(note || loadError) && <p className={note?.ok ? "ga-note" : "ga-error"} role="status">{note?.text ?? loadError}</p>}
    </div>
  );
}
