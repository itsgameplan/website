"use client";

import { useState } from "react";
import { ArchiveRestore } from "lucide-react";
import { ErrorLine, api } from "@/components/admin/workspace-shared";
import { formatDate } from "@/lib/format";

type Archived = { id: number; title: string; client_name: string; archived_at: string };

/** Admins only: archived projects, read when the section is opened, each with a Restore button. */
export function ArchivedProjects({ onRestored }: { onRestored: () => void }) {
  const [projects, setProjects] = useState<Archived[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const load = async () => {
    setError("");
    try { setProjects((await api<{ projects: Archived[] }>("/api/admin/projects/archived")).projects); }
    catch (err) { setError((err as Error).message); }
  };
  const restore = async (id: number) => {
    setBusy(id); setError("");
    try { await api(`/api/admin/projects/${id}/restore`, { method: "POST" }); setProjects((list) => list?.filter((p) => p.id !== id) ?? null); onRestored(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(null); }
  };
  return <details className="gp-archived" onToggle={(e) => { if (e.currentTarget.open) void load(); }}>
    <summary>Archived projects</summary>
    <div aria-live="polite"><ErrorLine message={error} />{!projects && !error && <p className="ga-muted">Loading…</p>}</div>
    {projects && !projects.length && <p className="ga-muted">Nothing is archived.</p>}
    {projects && projects.length > 0 && <ul>{projects.map((p) => <li key={p.id}>
      <span><strong>{p.title}</strong> <small className="ga-muted">{p.client_name} · archived {formatDate(p.archived_at)}</small></span>
      <button type="button" className="ga-btn ga-btn-ghost" aria-label={`Restore ${p.title}`} disabled={busy !== null} onClick={() => void restore(p.id)}><ArchiveRestore size={14} aria-hidden="true" /> {busy === p.id ? "Restoring…" : "Restore"}</button>
    </li>)}</ul>}
  </details>;
}
