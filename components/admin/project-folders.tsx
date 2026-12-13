"use client";

import { useState, type DragEvent, type FormEvent } from "react";
import { Check, Folder, FolderOpen, FolderPlus, Inbox, Layers, Pencil, Trash2, X } from "lucide-react";

export type FolderItem = { id: number; name: string; count: number };
export type Folders = { folders: FolderItem[]; unfiled: number; total: number };
/** "" = everything, "none" = items without a folder, otherwise a folder id */
export type FolderFilter = "" | "none" | `${number}`;

/** Drag payload types: a project card or a demo card being dragged onto a folder. */
export const PROJECT_DRAG = "application/x-gameplan-project";
export const DEMO_DRAG = "application/x-gameplan-demo";

/**
 * The folder strip above the project list (and, with noun "demo", the demo list). Each folder filters the list
 * when clicked and accepts a dragged card. Whoever can manage them can add, rename and delete folders; deleting a
 * folder never deletes what is in it (those items become unfiled).
 */
export function FolderBar({ data, active, onPick, onMove, onChanged, canManage, api = "/api/admin/folders", noun = "project", dragType = PROJECT_DRAG, hint }: {
  data: Folders | null; active: FolderFilter; onPick: (f: FolderFilter) => void;
  onMove: (itemId: number, folderId: number | null) => void; onChanged: () => void; canManage: boolean;
  api?: string; noun?: string; dragType?: string; hint?: string;
}) {
  const [over, setOver] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const write = async (path: string, method: string, body?: unknown) => {
    setBusy(true); setError("");
    try {
      const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const out = await res.json().catch(() => null);
      if (!res.ok) throw new Error(out?.error || "Request failed.");
      onChanged();
      return out as { id?: number } | null;
    } catch (err) { setError((err as Error).message); return null; } finally { setBusy(false); }
  };
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") ?? "");
    const made = await write(api, "POST", { name });
    if (made?.id) { setAdding(false); onPick(String(made.id) as FolderFilter); }
  };
  const rename = async (e: FormEvent<HTMLFormElement>, id: number) => {
    e.preventDefault();
    if (await write(`${api}/${id}`, "PATCH", { name: String(new FormData(e.currentTarget).get("name") ?? "") })) setRenaming(null);
  };
  const remove = async (f: FolderItem) => {
    if (!confirm(`Delete the folder "${f.name}"? Its ${f.count} ${noun}${f.count === 1 ? " stays" : "s stay"}, without a folder.`)) return;
    if (await write(`${api}/${f.id}`, "DELETE")) onPick("");
  };

  // a folder tile is a drop target for dragged cards
  const drop = (key: string, folderId: number | null) => ({
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(dragType)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(key); } },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault(); setOver(null);
      const id = Number(e.dataTransfer.getData(dragType));
      if (Number.isInteger(id) && id > 0) onMove(id, folderId);
    },
  });

  return (
    <div className="gx-folders gx-rise" aria-label={`${noun[0].toUpperCase()}${noun.slice(1)} folders`}>
      <div className="gx-folder-row" role="group" aria-label="Filter by folder">
        <button type="button" className={`gx-folder ${active === "" ? "is-on" : ""}`} aria-pressed={active === ""} onClick={() => onPick("")}>
          <Layers size={16} aria-hidden="true" /><span>All {noun}s</span><b>{data?.total ?? "–"}</b>
        </button>
        {data?.folders.map((f) => {
          const key = String(f.id) as FolderFilter;
          if (renaming === f.id) return (
            <form key={f.id} className="gx-folder gx-folder-form" onSubmit={(e) => rename(e, f.id)}>
              <FolderOpen size={16} aria-hidden="true" />
              <input name="name" defaultValue={f.name} aria-label="Folder name" required maxLength={80} autoFocus />
              <button className="gx-folder-icon" aria-label="Save folder name" disabled={busy}><Check size={14} /></button>
              <button type="button" className="gx-folder-icon" aria-label="Cancel rename" onClick={() => setRenaming(null)}><X size={14} /></button>
            </form>
          );
          return (
            <span key={f.id} className={`gx-folder-wrap ${over === key ? "is-over" : ""}`} {...(canManage ? drop(key, f.id) : {})}>
              <button type="button" className={`gx-folder ${active === key ? "is-on" : ""}`} aria-pressed={active === key} onClick={() => onPick(key)}>
                {active === key ? <FolderOpen size={16} aria-hidden="true" /> : <Folder size={16} aria-hidden="true" />}<span>{f.name}</span><b>{f.count}</b>
              </button>
              {canManage && active === key && <>
                <button type="button" className="gx-folder-icon" aria-label={`Rename folder ${f.name}`} onClick={() => setRenaming(f.id)}><Pencil size={13} /></button>
                <button type="button" className="gx-folder-icon gx-folder-del" aria-label={`Delete folder ${f.name}`} onClick={() => remove(f)} disabled={busy}><Trash2 size={13} /></button>
              </>}
            </span>
          );
        })}
        {data && data.folders.length > 0 && (
          <span className={`gx-folder-wrap ${over === "none" ? "is-over" : ""}`} {...(canManage ? drop("none", null) : {})}>
            <button type="button" className={`gx-folder gx-folder-none ${active === "none" ? "is-on" : ""}`} aria-pressed={active === "none"} onClick={() => onPick("none")}>
              <Inbox size={16} aria-hidden="true" /><span>No folder</span><b>{data.unfiled}</b>
            </button>
          </span>
        )}
        {canManage && (adding ? (
          <form className="gx-folder gx-folder-form" onSubmit={add}>
            <FolderPlus size={16} aria-hidden="true" />
            <input name="name" placeholder="Folder name" aria-label="New folder name" required maxLength={80} autoFocus />
            <button className="gx-folder-icon" aria-label="Create folder" disabled={busy}><Check size={14} /></button>
            <button type="button" className="gx-folder-icon" aria-label="Cancel new folder" onClick={() => { setAdding(false); setError(""); }}><X size={14} /></button>
          </form>
        ) : (
          <button type="button" className="gx-folder gx-folder-add" onClick={() => setAdding(true)}><FolderPlus size={16} aria-hidden="true" /><span>New folder</span></button>
        ))}
      </div>
      {canManage && data && data.folders.length > 0 && <p className="ga-small ga-muted gx-folder-hint">{hint ?? `Drag a ${noun} onto a folder, or use the folder menu on a ${noun}.`}</p>}
      {error && <p role="alert" className="ga-error">{error}</p>}
    </div>
  );
}

/** The folder menu on a project (or demo) card or row. */
export function FolderSelect({ projectId, title, value, folders, onMove }: { projectId: number; title: string; value: number | null; folders: FolderItem[]; onMove: (projectId: number, folderId: number | null) => void }) {
  return (
    <label className="gx-folder-select" title="Move to folder">
      <Folder size={13} aria-hidden="true" />
      <select aria-label={`Folder for ${title}`} value={value ?? ""} onChange={(e) => onMove(projectId, e.target.value ? Number(e.target.value) : null)}>
        <option value="">No folder</option>
        {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
    </label>
  );
}
