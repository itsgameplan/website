"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Folder, MonitorPlay, X } from "lucide-react";
import type { DemoLink, DemoTarget, ProjectDemo } from "@/lib/project-demos";
import type { Demo } from "@/lib/demos";
import { api, jsonInit } from "@/components/admin/credentials-box";
import { hueStyle, type Folders } from "@/components/admin/project-folders";
import { rise } from "@/components/admin/motion";

type Linked = { links: DemoLink[]; demos: ProjectDemo[] };
export type DemoChoice = DemoTarget & { name: string; count?: number; hue?: number | null };
const key = (t: DemoTarget) => `${t.kind}:${t.id}`;
const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** Chosen demos and folders as chips, plus a menu of the ones not chosen yet. Admins only: it reads the Demos page's lists. */
export function DemoPicker({ value, onAdd, onRemove, busy = false }: { value: DemoChoice[]; onAdd: (c: DemoChoice) => void; onRemove: (c: DemoChoice) => void; busy?: boolean }) {
  const [options, setOptions] = useState<DemoChoice[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    Promise.all([api<Folders>("/api/admin/demo-folders"), api<{ demos: Demo[] }>("/api/admin/demos")])
      .then(([f, d]) => { if (live) setOptions([...f.folders.map((x) => ({ kind: "folder" as const, id: x.id, name: x.name, count: x.count, hue: x.hue })), ...d.demos.map((x) => ({ kind: "demo" as const, id: x.id, name: x.title }))]); })
      .catch((e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, []);
  const free = (options ?? []).filter((o) => !value.some((v) => key(v) === key(o)));
  const folders = free.filter((o) => o.kind === "folder"), demos = free.filter((o) => o.kind === "demo");
  return (
    <div className="gx-demo-picker">
      {value.length > 0 && (
        <ul className="gx-demo-links">
          {value.map((v) => (
            <li key={key(v)} className={v.kind === "folder" ? "is-folder" : ""} style={hueStyle(v.hue ?? undefined)}>
              {v.kind === "folder" ? <Folder size={14} aria-label="Folder" /> : <MonitorPlay size={14} aria-label="Demo" />}
              <span>{v.name}</span>{v.kind === "folder" && <small>Live folder{v.count != null && ` · ${v.count} demo${v.count === 1 ? "" : "s"}`}</small>}
              <button type="button" aria-label={`Unlink ${v.name}`} title="Unlink from this project (nothing is deleted)" disabled={busy} onClick={() => onRemove(v)}><X size={13} /></button>
            </li>
          ))}
        </ul>
      )}
      <select aria-label="Link a demo or demo folder" value="" disabled={busy || !free.length} onChange={(e) => { const c = free.find((o) => key(o) === e.target.value); if (c) onAdd(c); }}>
        <option value="">{error ? "Demos unavailable" : !options ? "Loading demos…" : !options.length ? "No demos yet" : !free.length ? "Everything is linked" : "Link a demo or demo folder…"}</option>
        {folders.length > 0 && <optgroup label="Live folders: include demos added later">{folders.map((o) => <option key={key(o)} value={key(o)}>{o.name} ({o.count})</option>)}</optgroup>}
        {demos.length > 0 && <optgroup label="Single demos: only the one you pick">{demos.map((o) => <option key={key(o)} value={key(o)}>{o.name}</option>)}</optgroup>}
      </select>
      {error && <p className="ga-error" role="alert">{error}</p>}
    </div>
  );
}

/**
 * Demos linked to a project. On the Overview tab (`cards` off) it is only the link manager for admins; on the Demos
 * tab it also shows the demos themselves, to everyone on the project.
 */
export function ProjectDemos({ id, canLink, cards = false, onChanged }: { id: string; canLink: boolean; cards?: boolean; onChanged: () => void }) {
  const path = `/api/admin/projects/${id}/demos`;
  const [data, setData] = useState<Linked | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    let live = true;
    api<Linked>(path).then((d) => { if (live) setData(d); }).catch((e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [path]);
  const change = async (method: "POST" | "DELETE", c: DemoChoice) => {
    setBusy(true); setError(""); setNote("");
    const target = { kind: c.kind, id: c.id };
    try {
      setData(await api<Linked>(path, jsonInit(method, method === "POST" ? { targets: [target] } : target)));
      setNote(method === "DELETE" ? `“${c.name}” is no longer on this project. The ${c.kind === "folder" ? "folder and its demos are" : "demo is"} still on the Demos page.`
        : c.kind === "folder" ? `“${c.name}” is linked. Demos added to that folder later show here too.` : `“${c.name}” is linked.`);
      onChanged();
    }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="gp-section gx-glass">
      <h2>{cards ? "Demos" : "Linked demos"}</h2>
      {error && <p className="ga-error" role="alert">{error}</p>}
      {canLink && data && (
        <DemoPicker value={data.links} busy={busy} onAdd={(c) => change("POST", c)} onRemove={(c) => change("DELETE", c)} />
      )}
      {note && <p className="ga-note" role="status">{note}</p>}
      {!data && !error && <p className="gx-empty-line">Loading demos…</p>}
      {canLink && !cards && <p className="ga-muted ga-small">Everyone on the project sees these on its Demos tab. Linking gives no one guest access.</p>}
      {cards && data && data.demos.length === 0 && <p className="gx-empty-line">{data.links.length ? "The linked folder has no demos yet." : "No demos linked to this project."}</p>}
      {cards && data && data.demos.length > 0 && (
        <div className="ga-demo-grid gx-project-demos">
          {data.demos.map((d, i) => (
            <article key={d.id} className="ga-demo gx-rise" style={rise(i)}>
              <a className="ga-demo-cover" href={d.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${d.title}`}>
                {d.imageUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={d.imageUrl} alt="" />
                  : <MonitorPlay size={30} aria-hidden="true" />}
              </a>
              <div className="ga-demo-body">
                <div className="ga-demo-title"><h2>{d.title}</h2></div>
                <a className="ga-demo-link" href={d.url} target="_blank" rel="noopener noreferrer">{d.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}<ExternalLink size={13} /></a>
                {d.description && <p className="ga-muted ga-small">{d.description}</p>}
                {d.folder && <p className="ga-muted ga-small gx-demo-folder"><Folder size={12} aria-hidden="true" />{d.folder}</p>}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
