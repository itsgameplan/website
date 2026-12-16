"use client";

import { useState, type CSSProperties, type DragEvent, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Check, Folder, FolderOpen, FolderPlus, Inbox, Layers, Palette, Pencil, Trash2, X } from "lucide-react";
import type { FolderGuest } from "@/lib/demo-folder-guests";
import { autoHue } from "@/lib/folder-color";

/** something inside a folder, as named on its card */
export type FolderEntry = { id: number; title: string };
/** hue: the folder's colour (0-359). items: the first few things in it, when the list endpoint sends them. */
/** `projects`: how many live projects show this whole demo folder (demo folders only).
 * `guestCount`: how many people have a login for the whole demo folder; `guests`: who, for admins. */
export type FolderItem = { guestCount?: number; guests?: FolderGuest[]; id: number; name: string; count: number; hue?: number; projects?: number; items?: FolderEntry[] };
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
  const [preview, setPreview] = useState<number | null>(null);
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
  const remove = async (f: FolderItem) => {
    const linked = f.projects ? ` ${f.projects === 1 ? "1 project shows" : `${f.projects} projects show`} this folder and will lose that link.` : "";
    const losing = f.guestCount ? ` ${f.guestCount === 1 ? "1 folder guest loses" : `${f.guestCount} folder guests lose`} access.` : "";
    if (!confirm(`Delete the folder "${f.name}"? Its ${f.count} ${noun}${f.count === 1 ? " stays" : "s stay"}, without a folder.${linked}${losing}`)) return;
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
            <FolderEditor key={f.id} folder={preview == null ? f : { ...f, hue: preview }} api={api} onPreview={setPreview}
              onCancel={() => { setRenaming(null); setPreview(null); }} onDone={() => { setRenaming(null); setPreview(null); onChanged(); }} />
          );
          return (
            <span key={f.id} className={`gx-folder-wrap ${over === key ? "is-over" : ""}`} {...(canManage ? drop(key, f.id) : {})}>
              <button type="button" className={`gx-folder gx-folder-hued ${active === key ? "is-on" : ""}`} style={hueStyle(f.hue)} aria-pressed={active === key} onClick={() => onPick(key)}>
                {active === key ? <FolderOpen size={16} aria-hidden="true" /> : <Folder size={16} aria-hidden="true" />}<span>{f.name}</span><b>{f.count}</b>
              </button>
              {canManage && active === key && <>
                <button type="button" className="gx-folder-icon" aria-label={`Edit folder ${f.name}`} title="Rename or recolour" onClick={() => setRenaming(f.id)}><Pencil size={13} /></button>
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

/** A folder's colour as CSS: everything on its chip or card is drawn from this one hue. */
export const hueStyle = (hue: number | undefined) => (hue == null ? undefined : ({ ["--fh" as string]: hue }) as CSSProperties);

/**
 * Edits one folder: its name and its colour. The colour button opens a hue slider; the folder shows the new
 * colour while the slider moves (onPreview) and keeps it once saved. "Auto" goes back to the folder's own colour.
 */
export function FolderEditor({ folder, api, onDone, onCancel, onPreview }: {
  folder: FolderItem; api: string; onDone: () => void; onCancel: () => void; onPreview?: (hue: number | null) => void;
}) {
  // undefined = colour untouched, null = back to automatic, a number = the chosen hue
  const [hue, setHue] = useState<number | null | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shown = hue === undefined ? folder.hue ?? autoHue(folder.id) : hue === null ? autoHue(folder.id) : hue;
  const choose = (next: number | null) => { setHue(next); onPreview?.(next === null ? autoHue(folder.id) : next); };
  const cancel = () => { onPreview?.(null); onCancel(); };
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); e.stopPropagation();
    setBusy(true); setError("");
    try {
      const name = String(new FormData(e.currentTarget).get("name") ?? "");
      const res = await fetch(`${api}/${folder.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, ...(hue === undefined ? {} : { hue }) }) });
      const out = await res.json().catch(() => null);
      if (!res.ok) throw new Error(out?.error || "Could not save the folder.");
      onPreview?.(null); onDone();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <form className="gx-folder gx-folder-form gx-folder-edit" style={hueStyle(shown)} onSubmit={save} aria-label={`Edit folder ${folder.name}`}>
      <FolderOpen size={16} aria-hidden="true" />
      <input name="name" defaultValue={folder.name} aria-label="Folder name" required maxLength={80} autoFocus />
      <button type="button" className={`gx-folder-icon gx-hue-btn ${picking ? "is-on" : ""}`} aria-label="Folder colour" aria-expanded={picking} title="Folder colour" onClick={() => setPicking((p) => !p)}><Palette size={14} /><i aria-hidden="true" /></button>
      <button className="gx-folder-icon" aria-label="Save folder" disabled={busy}><Check size={14} /></button>
      <button type="button" className="gx-folder-icon" aria-label="Cancel editing" onClick={cancel}><X size={14} /></button>
      {picking && (
        <div className="gx-hue-pop" role="group" aria-label="Folder colour">
          <span className="gx-hue-swatch" aria-hidden="true" />
          <input type="range" className="gx-hue-range" min={0} max={359} step={1} value={shown} aria-label="Colour" aria-valuetext={`Hue ${shown}`} onChange={(e) => choose(Number(e.target.value))} />
          <button type="button" className="gx-hue-auto" onClick={() => choose(null)} title="Use this folder's automatic colour">Auto</button>
        </div>
      )}
      {error && <p role="alert" className="ga-error gx-folder-edit-error">{error}</p>}
    </form>
  );
}

/**
 * Folder cards for the "All" view: one card per folder that has something in it, in the folder's colour, naming
 * the first few things inside. Opening a card filters the list to that folder; a dragged project or demo can be
 * dropped on it; whoever can manage folders can rename and recolour it from the pencil.
 */
export function FolderCards({ folders, itemsOf, onOpen, onMove, onChanged, canManage, api = "/api/admin/folders", noun = "project", dragType = PROJECT_DRAG, itemHref }: {
  folders: FolderItem[]; itemsOf?: (folderId: number) => FolderEntry[]; onOpen: (f: FolderFilter) => void;
  onMove: (itemId: number, folderId: number | null) => void; onChanged: () => void; canManage: boolean;
  api?: string; noun?: string; dragType?: string; itemHref?: (id: number) => string;
}) {
  const [over, setOver] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ id: number; hue: number } | null>(null);
  const filled = folders.filter((f) => f.count > 0);
  if (!filled.length) return null;
  return (
    <div className="gx-fcards" role="list" aria-label={`${noun[0].toUpperCase()}${noun.slice(1)} folders`}>
      {filled.map((f, i) => {
        const items = itemsOf ? itemsOf(f.id) : f.items ?? [];
        const more = f.count - Math.min(items.length, 4);
        const hue = preview?.id === f.id ? preview.hue : f.hue;
        const drop = canManage ? {
          onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(dragType)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(f.id); } },
          onDragLeave: () => setOver((o) => (o === f.id ? null : o)),
          onDrop: (e: DragEvent) => { e.preventDefault(); setOver(null); const id = Number(e.dataTransfer.getData(dragType)); if (Number.isInteger(id) && id > 0) onMove(id, f.id); },
        } : {};
        return (
          <article key={f.id} role="listitem" className={`gx-fcard gx-rise ${over === f.id ? "is-over" : ""} ${editing === f.id ? "is-editing" : ""}`} style={{ ...hueStyle(hue), ["--i" as string]: Math.min(i, 14) }} {...drop}>
            <span className="gx-fcard-back" aria-hidden="true" />
            <span className="gx-fcard-papers" aria-hidden="true" style={{ ["--sheets" as string]: Math.min(items.length, 3) }}>
              {items.slice(0, 3).map((it, n) => <span key={it.id} className="gx-fcard-paper" style={{ ["--n" as string]: n }}>{it.title}</span>)}
            </span>
            <div className="gx-fcard-front">
              <div className="gx-fcard-head">
                <span className="gx-fcard-icon" aria-hidden="true"><Folder size={18} className="gx-fcard-closed" /><FolderOpen size={18} className="gx-fcard-opened" /></span>
                <h3>{f.name}</h3>
                <b>{f.count}</b>
              </div>
              <ul className="gx-fcard-items">
                {items.slice(0, 4).map((it) => <li key={it.id}>{itemHref ? <Link href={itemHref(it.id)}>{it.title}</Link> : <span>{it.title}</span>}</li>)}
                {more > 0 && <li className="gx-fcard-more">+{more} more</li>}
              </ul>
              <span className="gx-fcard-cta">Open folder<ArrowRight size={14} aria-hidden="true" /></span>
            </div>
            <button type="button" className="gx-fcard-open" aria-label={`Open folder ${f.name} (${f.count} ${noun}${f.count === 1 ? "" : "s"})`} onClick={() => onOpen(String(f.id) as FolderFilter)} />
            {canManage && editing !== f.id && <button type="button" className="gx-folder-icon gx-fcard-edit" aria-label={`Edit folder ${f.name}`} title="Rename or recolour" onClick={() => setEditing(f.id)}><Pencil size={13} /></button>}
            {editing === f.id && (
              <div className="gx-fcard-editor">
                <FolderEditor folder={f} api={api} onPreview={(h) => setPreview(h == null ? null : { id: f.id, hue: h })} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); onChanged(); }} />
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
