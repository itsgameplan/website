"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Archive, CalendarClock, Check, Folder, GitBranch, ImagePlus, FolderKanban, Link2, MonitorPlay, Pencil, Plus, RefreshCw, Rocket, RotateCcw, Search, Trash2, Trophy, UserPlus, X } from "lucide-react";
import type { FolderGuest } from "@/lib/demo-folder-guests";
import type { Demo, DemoGuest } from "@/lib/demos";
import type { AppRole, AppUser } from "@/lib/permissions";
import type { HostingOptions } from "@/lib/hosting/read";
import { isAdminRole } from "@/lib/roles";
import { ConvertDemo } from "@/components/admin/convert-demo";
import { api, CredentialsBox, jsonInit } from "@/components/admin/credentials-box";
import { DeleteHosting } from "@/components/admin/hosting/delete-hosting";
import { DemoDrawer } from "@/components/admin/hosting/demo-drawer";
import { DemoMenu } from "@/components/admin/hosting/demo-menu";
import { HostedSummary } from "@/components/admin/hosting/hosted-summary";
import { CopyLink, DemoAddress, hostingGone, openAddress } from "@/components/admin/hosting/parts";
import { RepositoryFields } from "@/components/admin/hosting/repository-fields";
import { useDemoChange } from "@/components/admin/hosting/use-demo-change";
import { useLiveHosting, type LiveStatus } from "@/components/admin/hosting/use-live-hosting";
import { CountUp, rise } from "@/components/admin/motion";
import { formatStamp } from "@/lib/format";
import { setUrlParams } from "@/components/admin/url-state";
import { DEMO_DRAG, FolderBar, FolderCards, FolderSelect, type FolderFilter, type FolderItem, type Folders } from "@/components/admin/project-folders";

const fmt = (iso: string) => formatStamp(iso);
/** ISO → value for <input type="datetime-local"> in the admin's own time zone */
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : "");
const DAY = 24 * 60 * 60 * 1000;

/** a guest of one demo, or of a whole folder */
type Guest = DemoGuest | FolderGuest;

function guestStatus(g: Guest, now = Date.now()) {
  if (now < new Date(g.startsAt).getTime()) return { key: "scheduled", label: "Scheduled" };
  if (now >= new Date(g.endsAt).getTime()) return { key: "expired", label: "Expired" };
  return { key: "active", label: "Active" };
}

type Cred = { title: string; email: string; password: string };

type Filing = { folders: FolderItem[]; onMove: (demoId: number, folderId: number | null) => void };

/**
 * Demos: links (with a cover image) shown as cards, each with its own guests and their access windows.
 * A folder can also have guests, shown above its demos: one login for everything in it.
 * Folders group the cards: pick one to filter, drag a card's cover onto a folder, or use the folder menu on a card.
 * A demo is a plain link, or a site deployed from a GitHub repository (components/admin/hosting). Archived ones have their own view.
 * Admins see every demo and say who looks after it; salespeople see their own, and use the folders without changing them.
 */
export function DemosPanel({ user, initial, initialFolders }: { user: AppUser; initial?: Demo[]; initialFolders?: Folders }) {
  const admin = isAdminRole(user.role);
  const [converting, setConverting] = useState<Demo | null>(null);
  const [unhosting, setUnhosting] = useState<Demo | null>(null); // whose hosting is about to be deleted
  const [drawerSettings, setDrawerSettings] = useState(false);
  const [note, setNote] = useState("");
  const [demos, setDemos] = useState<Demo[] | null>(initial ?? null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!initial);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const [cred, setCred] = useState<Cred | null>(null);
  const [folders, setFolders] = useState<Folders | null>(initialFolders ?? null);
  // the folder and the search live in the URL, so refresh, links and Back keep them
  const params = useSearchParams();
  const asked = params.get("folder") ?? "";
  const folder = (asked === "none" || /^[1-9]\d*$/.test(asked) ? asked : "") as FolderFilter;
  const setFolder = (f: FolderFilter) => setUrlParams({ folder: f }, "push");
  const search = params.get("search") ?? "";
  const term = search.trim().toLowerCase();
  const archivedView = params.get("show") === "archived";
  const openId = params.get("demo"); // whose details are open; notifications link here

  const load = useCallback(() => {
    api<{ demos: Demo[] }>("/api/admin/demos")
      .then((b) => { setDemos(b.demos); setError(""); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    api<Folders>("/api/admin/demo-folders").then(setFolders).catch((e) => setError(e.message));
  }, []);
  const changed = (text: string) => { setNote(text); load(); };
  const openDetails = (id: number, settings: boolean) => { setDrawerSettings(settings); setUrlParams({ demo: id }, "push"); };
  // file a demo under a folder (drag and drop, or the folder menu on its card)
  const folderById = (id: number | null) => (id == null ? undefined : folders?.folders.find((f) => f.id === id));
  const folderGuests = (d: Demo) => folderById(d.folderId)?.guestCount ?? 0;
  const move = async (demoId: number, folderId: number | null) => {
    const target = folderById(folderId), demo = demos?.find((d) => d.id === demoId);
    if (target?.guestCount && demo?.folderId !== folderId && !window.confirm(`Move "${demo?.title ?? "this demo"}" to "${target.name}"? ${target.guestCount === 1 ? "The folder's guest" : `The folder's ${target.guestCount} guests`} will be able to open it.`)) return;
    setError("");
    try { await api(`/api/admin/demos/${demoId}`, jsonInit("PATCH", { folderId })); load(); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not move the demo."); }
  };
  const filing: Filing | undefined = folders ? { folders: folders.folders, onMove: move } : undefined;
  // a folder that was deleted elsewhere falls back to everything
  const activeFolder: FolderFilter = folder && folder !== "none" && !folders?.folders.some((f) => String(f.id) === folder) ? "" : folder;
  // "All demos": folders that hold something show as cards, and the grid below holds only the unfiled demos.
  // A search goes back to one flat list, so nothing inside a folder is hidden from it.
  const grouped = !archivedView && activeFolder === "" && !term && Boolean(folders?.folders.some((f) => f.count > 0));
  const matches = (d: Demo) => !term || [d.title, d.url, d.description ?? "", d.hosting?.repository ?? "", ...[...d.guests, ...(folderById(d.folderId)?.guests ?? [])].flatMap((g) => [g.name, g.email])].some((v) => v.toLowerCase().includes(term));
  const current = demos?.filter((d) => !d.archivedAt) ?? [];
  const archivedCount = (demos?.length ?? 0) - current.length;
  const shown = demos?.filter((d) => matches(d) && Boolean(d.archivedAt) === archivedView && (archivedView || (grouped || activeFolder === "none" ? d.folderId == null : activeFolder === "" || String(d.folderId) === activeFolder))) ?? null;
  const opened = openId ? demos?.find((d) => String(d.id) === openId) ?? null : null;
  const onStatus = useCallback((list: LiveStatus[]) => setDemos((all) => all?.map((d) => ({ ...d, ...list.find((s) => s.id === d.id) })) ?? null), []);
  useLiveHosting([...(archivedView ? shown ?? [] : current), ...(opened?.archivedAt && !archivedView ? [opened] : [])], onStatus, load);
  // the server rendered the list; only fetch on mount when it did not
  const skipFirst = useRef(Boolean(initial));
  useEffect(() => { if (skipFirst.current) { skipFirst.current = false; return; } load(); }, [load]);
  const [now] = useState(() => Date.now());
  const guests: Guest[] = [...current.flatMap((d) => d.guests), ...(folders?.folders.flatMap((f) => f.guests ?? []) ?? [])];
  const activeGuests = guests.filter((g) => guestStatus(g, now).key === "active").length;
  const scheduledGuests = guests.filter((g) => guestStatus(g, now).key === "scheduled").length;

  const removeDemo = async (d: Demo) => {
    const losing = d.guests.length + folderGuests(d);
    const effects = [
      losing ? `${losing} guest${losing === 1 ? " loses" : "s lose"} access to it.` : "",
      d.projects.length ? `It disappears from ${d.projects.map((p) => p.title).join(", ")}.` : "",
      "The demo website itself is not touched. This can't be undone.",
    ].filter(Boolean);
    if (!window.confirm(`Delete the demo "${d.title}"? ${effects.join(" ")}`)) return;
    try { await api(`/api/admin/demos/${d.id}`, { method: "DELETE" }); load(); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not delete the demo."); }
  };

  const editing = editingId == null ? null : demos?.find((d) => d.id === editingId) ?? null;
  const editDemo = (d: Demo) => { setAdding(false); setEditingId(d.id); window.requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })); };

  const openFolder = !archivedView && activeFolder && activeFolder !== "none" ? folderById(Number(activeFolder)) : undefined;
  const guestLoginUrl = typeof window === "undefined" ? "/en/demo" : `${window.location.origin}/en/demo`;

  return (
    <section className="ga-pad gx-page">
      <div className="ga-head gx-rise">
        <div>
          <h1>Demos</h1>
        </div>
        <div className="ga-head-actions">
          <button type="button" className="ga-btn ga-btn-ghost" onClick={() => { setLoading(true); load(); }} aria-label="Refresh"><RefreshCw size={15} className={loading ? "ga-spin" : ""} />Refresh</button>
          {!adding && <button type="button" className="ga-btn ga-btn-primary" onClick={() => { setEditingId(null); setAdding(true); }}><Plus size={15} />New demo</button>}
        </div>
      </div>

      {current.length > 0 && !archivedView && (
        <div className="gx-kpis gx-kpis-3">
          <div className="gx-kpi gx-glass gx-rise" style={rise(1)}><span className="gx-kpi-label">Demos</span><strong className="gx-kpi-value"><CountUp value={current.length} /></strong><small>links shared with guests</small></div>
          <div className="gx-kpi gx-glass gx-rise gx-tone-green" style={rise(2)}><span className="gx-kpi-label">Active guests</span><strong className="gx-kpi-value"><CountUp value={activeGuests} /></strong><small>can sign in right now</small></div>
          <div className="gx-kpi gx-glass gx-rise gx-tone-blue" style={rise(3)}><span className="gx-kpi-label">Scheduled</span><strong className="gx-kpi-value"><CountUp value={scheduledGuests} /></strong><small>access starts later</small></div>
        </div>
      )}

      <div ref={formRef}>
        {adding && <DemoForm admin={admin} folders={folders?.folders ?? []} defaultFolder={activeFolder && activeFolder !== "none" ? activeFolder : ""} onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); setUrlParams({ show: null }); load(); }} />}
        {editing && <DemoForm key={editing.id} admin={admin} demo={editing} folders={folders?.folders ?? []} defaultFolder="" onCancel={() => setEditingId(null)} onSaved={() => { setEditingId(null); load(); }} />}
      </div>
      {converting && <ConvertDemo key={converting.id} demoId={converting.id} title={converting.title} onClose={() => setConverting(null)} />}
      {unhosting && <DeleteHosting key={unhosting.id} demo={unhosting} folderGuests={folderGuests(unhosting)} onClose={() => setUnhosting(null)} onDone={changed} />}
      {opened && <DemoDrawer key={opened.id} demo={opened} admin={admin} settings={drawerSettings} onClose={() => setUrlParams({ demo: null })} onChanged={changed} />}
      {openId && demos && !opened && <p className="ga-muted" role="status">That demo was deleted, or you can&apos;t see it.</p>}
      {cred && <CredentialsBox {...cred} loginUrl={guestLoginUrl} onClose={() => setCred(null)} />}
      {error && <p className="ga-error" role="alert">{error}</p>}
      {note && <p className="ga-note" role="status">{note}</p>}

      {demos && demos.length === 0 && !adding && (
        <div className="ga-empty">
          <MonitorPlay size={28} aria-hidden="true" />
          <p>No demos yet.</p>
          <button type="button" className="ga-btn ga-btn-primary" onClick={() => setAdding(true)}><Plus size={15} />Add the first demo</button>
        </div>
      )}

      {demos && demos.length > 0 && (
        <div className="gx-toolbar gx-glass">
          <label className="ga-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search demos" placeholder="Search demo, link or guest" defaultValue={search} onChange={(e) => setUrlParams({ search: e.target.value })} /></label>
          {(archivedCount > 0 || archivedView) && <button type="button" className="ga-btn ga-btn-ghost gx-toggle" aria-pressed={archivedView} onClick={() => setUrlParams({ show: archivedView ? null : "archived" }, "push")}><Archive size={14} aria-hidden="true" />Archived ({archivedCount})</button>}
        </div>
      )}
      {current.length > 0 && !archivedView && (
        <FolderBar data={folders} active={activeFolder} onPick={setFolder} onMove={move} onChanged={load} canManage={admin}
          api="/api/admin/demo-folders" noun="demo" dragType={DEMO_DRAG} hint="Drag a demo by its cover onto a folder, or use the folder menu on a demo." />
      )}
      {grouped && folders && (
        <FolderCards folders={folders.folders} itemsOf={(id) => current.filter((d) => d.folderId === id)} onOpen={setFolder} onMove={move} onChanged={load} canManage={admin}
          api="/api/admin/demo-folders" noun="demo" dragType={DEMO_DRAG} />
      )}
      {admin && openFolder && <FolderGuests key={openFolder.id} folder={openFolder} onChanged={load} onCredentials={setCred} onError={setError} />}
      {grouped && shown && shown.length > 0 && <h2 className="gx-fcards-rest">Not in a folder</h2>}
      {demos && demos.length > 0 && shown?.length === 0 && !grouped && <p className="ga-empty">{term ? "No demos match this search." : archivedView ? "No archived demos." : activeFolder === "none" ? "Every demo is in a folder." : `No demos in this folder yet. ${admin ? "Drag one here, or use" : "Use"} the folder menu on a demo.`}</p>}

      <div className="ga-demo-grid" aria-busy={loading}>
        {shown?.map((d, i) => <DemoCard key={d.id} index={i} demo={d} admin={admin} folderGuests={folderGuests(d)} filing={filing} onConvert={() => setConverting(d)} onEdit={() => editDemo(d)} onRemove={() => removeDemo(d)} onDetails={(settings) => openDetails(d.id, settings)} onDeleteHosting={() => setUnhosting(d)} onDone={changed} onChanged={load} onCredentials={setCred} onError={setError} />)}
      </div>
    </section>
  );
}

const DEMO_OWNER_ROLES: AppRole[] = ["OWNER", "ADMIN", "SALES"];

/** Who looks after the demo (admins choose). The current owner stays listed even when they can no longer be chosen. */
function OwnerSelect({ owner, value, onChange }: { owner: Demo["owner"]; value: string; onChange: (id: string) => void }) {
  const [staff, setStaff] = useState<{ id: string; name: string; role: AppRole }[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<{ members: typeof staff }>("/api/admin/staff").then((b) => { if (live) setStaff(b.members.filter((m) => DEMO_OWNER_ROLES.includes(m.role))); }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);
  return (
    <label><span>Owner <em className="ga-muted">{error || "can see and manage this demo"}</em></span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Admins only</option>
        {owner && !staff.some((s) => s.id === owner.id) && <option value={owner.id}>{owner.name}</option>}
        {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>
  );
}

/**
 * The form for a new demo, or (with `demo`) for editing one: details, cover image and folder. A new demo is an existing
 * link or, when hosting is turned on, a GitHub repository. Both parts stay in place, so changing your mind keeps what you typed.
 */
function DemoForm({ demo, admin, folders, defaultFolder, onCancel, onSaved }: { demo?: Demo; admin: boolean; folders: FolderItem[]; defaultFolder: string; onCancel: () => void; onSaved: () => void }) {
  // "" = no folder, "new" = create one with the typed name, otherwise an existing folder id
  const [folderChoice, setFolderChoice] = useState(demo ? (demo.folderId == null ? "" : String(demo.folderId)) : defaultFolder);
  const chosenFolder = folders.find((f) => String(f.id) === folderChoice);
  const savedOwner = demo?.owner?.id ?? "";
  const [ownerId, setOwnerId] = useState(savedOwner);
  const [preview, setPreview] = useState<string | null>(null);
  // editing: the current cover stays unless a new file is picked or it is removed
  const [removeImage, setRemoveImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [options, setOptions] = useState<HostingOptions | null>(null);
  const [github, setGithub] = useState(false);
  const [deployable, setDeployable] = useState(false);
  const [requestKey] = useState(() => crypto.randomUUID()); // one form makes one demo, however often it is sent
  const isNew = !demo;
  useEffect(() => {
    if (!isNew) return;
    let live = true;
    api<HostingOptions>("/api/admin/demo-hosting").then((o) => { if (live) setOptions(o); }).catch(() => {}); // the link form works without it
    return () => { live = false; };
  }, [isNew]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const shownImage = preview ?? (removeImage ? null : demo?.imageUrl ?? null);

  const pick = (file?: File) => {
    if (preview) URL.revokeObjectURL(preview);
    if (file && file.size > 5 * 1024 * 1024) { setError("The image must be 5 MB or smaller."); if (fileRef.current) fileRef.current.value = ""; setPreview(null); return; }
    setError("");
    setPreview(file ? URL.createObjectURL(file) : null);
    if (file) setRemoveImage(false);
  };
  const clearImage = () => {
    if (preview) URL.revokeObjectURL(preview);
    if (fileRef.current) fileRef.current.value = "";
    setPreview(null); setRemoveImage(true);
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const form = new FormData(e.currentTarget);
      const newName = String(form.get("newFolderName") ?? "").trim();
      form.delete("newFolderName"); form.delete("folderChoice");
      if (admin && ownerId !== savedOwner) form.set("ownerId", ownerId); // sent only when changed
      let folderId = folderChoice === "new" ? "" : folderChoice;
      if (folderChoice === "new") {
        const existing = folders.find((f) => f.name.toLowerCase() === newName.toLowerCase());
        folderId = String(existing ? existing.id : (await api<{ id: number }>("/api/admin/demo-folders", jsonInit("POST", { name: newName }))).id);
        setFolderChoice(folderId); // a retry after a failed save reuses the folder just made
      }
      if (demo) {
        form.set("folderId", folderId); // "" = no folder
        if (removeImage && !preview) form.set("removeImage", "1");
        await api(`/api/admin/demos/${demo.id}`, { method: "PATCH", body: form });
      } else {
        if (folderId) form.set("folderId", folderId);
        await api("/api/admin/demos", { method: "POST", body: form });
      }
      onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save the demo."); setBusy(false); }
  };

  return (
    <form className="ga-card ga-form ga-new-demo" onSubmit={submit} aria-label={demo ? `Edit ${demo.title}` : "New demo"}>
      <h2>{demo ? "Edit demo" : "New demo"}</h2>
      {options?.enabled && (
        <div className="gx-method">
          <div className="gx-seg" role="group" aria-label="Where the demo comes from">
            <button type="button" className={github ? "" : "is-on"} aria-pressed={!github} disabled={busy} onClick={() => setGithub(false)}><Link2 size={14} aria-hidden="true" />Existing link</button>
            <button type="button" className={github ? "is-on" : ""} aria-pressed={github} disabled={busy || !options.ready} onClick={() => setGithub(true)}><GitBranch size={14} aria-hidden="true" />GitHub repository</button>
          </div>
          {!options.ready && <p className="ga-muted ga-small">{options.reason} {admin ? <Link className="gx-link" href="/admin/settings?tab=integrations">Open the integrations</Link> : "An admin can do this in Settings."}</p>}
        </div>
      )}
      <div className="ga-new-demo-grid">
        <div className="ga-drop-wrap">
          <label className="ga-drop">
            {shownImage
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={shownImage} alt="Cover preview" />
              : <span className="ga-drop-empty"><ImagePlus size={22} aria-hidden="true" />Cover image<span className="ga-muted ga-small">PNG, JPG, WebP · up to 5 MB · optional</span></span>}
            <input ref={fileRef} type="file" name="image" aria-label="Cover image" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          {shownImage && (
            <div className="ga-drop-actions">
              <span className="ga-muted ga-small">Click the picture to replace it</span>
              <button type="button" className="ga-link-btn ga-link-danger" onClick={clearImage}><Trash2 size={12} />Remove picture</button>
            </div>
          )}
        </div>
        <div className="ga-form">
          <label><span>Title</span><input name="title" required maxLength={160} defaultValue={demo?.title} placeholder="Stadium ticketing prototype" /></label>
          {!demo?.hosting && <div hidden={github}><label><span>Demo link</span><input name="url" type="url" required disabled={github} defaultValue={demo?.url} placeholder="https://demo.example.com" /></label></div>}
          <label><span>Description <em className="ga-muted">optional, shown to guests</em></span><textarea name="description" rows={3} maxLength={600} defaultValue={demo?.description ?? ""} /></label>
          <label><span>Folder <em className="ga-muted">optional</em></span>
            <select name="folderChoice" value={folderChoice} onChange={(e) => setFolderChoice(e.target.value)}>
              <option value="">No folder</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              {folderChoice && folderChoice !== "new" && !folders.some((f) => String(f.id) === folderChoice) && <option value={folderChoice}>New folder</option>}
              {admin && <option value="new">+ New folder…</option>}
            </select>
          </label>
          {chosenFolder?.guestCount ? <p className="ga-muted ga-small">{chosenFolder.guestCount === 1 ? "This folder's guest" : `This folder's ${chosenFolder.guestCount} guests`} can open the demo.</p> : null}
          {folderChoice === "new" && <label><span>New folder name</span><input name="newFolderName" required maxLength={80} placeholder="e.g. Client demos" /></label>}
          {admin && <OwnerSelect owner={demo?.owner ?? null} value={ownerId} onChange={setOwnerId} />}
        </div>
      </div>
      {options?.ready && <RepositoryFields active={github} admin={admin} privateReady={options.privateReady} requestKey={requestKey} onReady={setDeployable} />}
      {error && <p className="ga-error" role="alert">{error}</p>}
      <div className="ga-actions">
        {github
          ? <button type="submit" className="ga-btn ga-btn-primary" disabled={busy || !deployable}><Rocket size={15} aria-hidden="true" />{busy ? "Starting…" : "Deploy"}</button>
          : <button type="submit" className="ga-btn ga-btn-primary" disabled={busy}>{demo ? <Check size={15} /> : <Plus size={15} />}{busy ? "Saving…" : demo ? "Save changes" : "Save demo"}</button>}
        <button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function DemoCard({ demo, admin, index = 0, folderGuests, filing, onConvert, onEdit, onRemove, onDetails, onDeleteHosting, onDone, onChanged, onCredentials, onError }: {
  demo: Demo; admin: boolean; index?: number; /** guests of the folder it is in */ folderGuests: number; filing?: Filing; onConvert: () => void; onEdit: () => void; onRemove: () => void; onDetails: (settings: boolean) => void; onDeleteHosting: () => void;
  onDone: (note: string) => void; onChanged: () => void; onCredentials: (c: Cred) => void; onError: (m: string) => void;
}) {
  const { busy, error, change } = useDemoChange(demo, onDone);
  const url = openAddress(demo);
  // a project starts from a version the client could see
  const convertible = !demo.archivedAt && (!demo.hosting || (demo.hosting.live && !hostingGone(demo.hosting)));
  const [addingGuest, setAddingGuest] = useState(false);
  // the cover is the drag handle, so the guest forms below stay ordinary inputs
  const draggable = Boolean(filing) && admin;
  const drag = draggable ? { draggable: true, title: "Drag onto a folder", onDragStart: (e: DragEvent<HTMLElement>) => { e.dataTransfer.setData(DEMO_DRAG, String(demo.id)); e.dataTransfer.setData("text/plain", demo.title); e.dataTransfer.effectAllowed = "move"; } } : {};
  const active = demo.guests.filter((g) => guestStatus(g).key === "active").length;
  const won = demo.converted;
  const shownOn = demo.projects.filter((p) => p.id !== won?.projectId); // the won project has its own line
  return (
    <article className="ga-demo gx-glass gx-rise gx-shine" style={rise(index)}>
      <div className={`ga-demo-cover ${draggable ? "gx-draggable" : ""}`} {...drag}>
        {demo.imageUrl
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={demo.imageUrl} alt="" draggable={false} />
          : <MonitorPlay size={30} aria-hidden="true" />}
      </div>
      <div className="ga-demo-body">
        <div className="ga-demo-title">
          <h2>{demo.title}</h2>
          <span className="ga-demo-tools">
            <button type="button" className="ga-icon-btn" onClick={onEdit} aria-label={`Edit ${demo.title}`} title="Edit demo"><Pencil size={15} /></button>
            <DemoMenu demo={demo} admin={admin} on={{ change, details: onDetails, deleteHosting: onDeleteHosting, deleteDemo: onRemove }} />
          </span>
        </div>
        {url && <div className="gx-demo-address"><DemoAddress url={url} /><CopyLink url={url} title={demo.title} /></div>}
        <HostedSummary demo={demo} busy={busy} onRetry={() => change("deploy")} />
        {error && <p className="ga-error" role="alert">{error}</p>}
        {demo.description && <p className="ga-muted ga-small">{demo.description}</p>}
        {admin && demo.owner && <p className="ga-muted ga-small">Owner: {demo.owner.name}</p>}
        {won
          ? <p className="ga-small gx-demo-won"><span className="gx-won"><Trophy size={12} aria-hidden="true" />Won</span><span>{won.title}</span>{won.archived ? <span className="ga-muted">archived</span> : won.canOpen && <Link className="gx-link" href={`/admin/projects/${won.projectId}`} aria-label={`Open project ${won.title}`}>Open project</Link>}</p>
          : convertible && <button type="button" className="ga-btn ga-btn-ghost gx-demo-convert" onClick={onConvert} aria-haspopup="dialog" aria-label={`Convert ${demo.title} to a project`}><FolderKanban size={14} aria-hidden="true" />Convert to project</button>}
        {shownOn.length > 0 && (
          <p className="ga-muted ga-small gx-demo-projects"><FolderKanban size={13} aria-hidden="true" />Shown on {shownOn.map((p, i) => <span key={p.id}>{i > 0 && ", "}<Link href={`/admin/projects/${p.id}?tab=demos`}>{p.title}</Link>{p.via === "folder" && " (via folder)"}</span>)}</p>
        )}
        {filing && <FolderSelect projectId={demo.id} title={demo.title} value={demo.folderId} folders={filing.folders} onMove={filing.onMove} />}

        <div className="ga-guests">
          <div className="ga-guests-head">
            <span className="ga-label">Guests</span>
            <span className="ga-muted ga-small">{demo.archivedAt && demo.guests.length ? "No access while archived" : demo.guests.length ? `${active} of ${demo.guests.length} active now` : folderGuests ? "None of its own" : "None yet"}</span>
          </div>
          {folderGuests > 0 && <p className="ga-muted ga-small ga-folder-note"><Folder size={13} aria-hidden="true" />Also open to {folderGuests === 1 ? "1 guest" : `${folderGuests} guests`} of its folder</p>}
          <ul className="ga-guest-list">
            {demo.guests.map((g) => <GuestRow key={g.id} guest={g} path={`/api/admin/guests/${g.id}`} place="this demo" onChanged={onChanged} onCredentials={onCredentials} onError={onError} />)}
          </ul>
          {addingGuest
            ? <GuestForm path={`/api/admin/demos/${demo.id}/guests`} place="this demo" onCancel={() => setAddingGuest(false)} onSaved={(c) => { setAddingGuest(false); onCredentials(c); onChanged(); }} />
            : <button type="button" className="ga-btn ga-btn-ghost ga-add-guest" onClick={() => setAddingGuest(true)}><UserPlus size={14} />Add guest</button>}
        </div>
      </div>
    </article>
  );
}

/** The guests of the open folder: one login each, for every demo in it now or filed in it later. Admins only. */
function FolderGuests({ folder, onChanged, onCredentials, onError }: { folder: FolderItem; onChanged: () => void; onCredentials: (c: Cred) => void; onError: (m: string) => void }) {
  const [adding, setAdding] = useState(false);
  const guests = folder.guests ?? [];
  const place = `every demo in "${folder.name}"`;
  return (
    <section className="ga-card ga-folder-guests" aria-labelledby="folder-guests-title">
      <div className="ga-guests-head">
        <h2 id="folder-guests-title">Folder guests</h2>
        <span className="ga-muted ga-small">{guests.length ? `${guests.filter((g) => guestStatus(g).key === "active").length} of ${guests.length} active now` : "None yet"}</span>
      </div>
      <p className="ga-muted ga-small">One login opens every demo in this folder, including demos you add to it later.</p>
      <ul className="ga-guest-list">
        {guests.map((g) => <GuestRow key={g.id} guest={g} path={`/api/admin/demo-folder-guests/${g.id}`} place={place} onChanged={onChanged} onCredentials={onCredentials} onError={onError} />)}
      </ul>
      {adding
        ? <GuestForm path={`/api/admin/demo-folders/${folder.id}/guests`} place={place} onCancel={() => setAdding(false)} onSaved={(c) => { setAdding(false); onCredentials(c); onChanged(); }} />
        : <button type="button" className="ga-btn ga-btn-ghost ga-add-guest" onClick={() => setAdding(true)}><UserPlus size={14} />Add folder guest</button>}
    </section>
  );
}

function WindowInputs({ start, end, setStart, setEnd }: { start: string; end: string; setStart: (v: string) => void; setEnd: (v: string) => void }) {
  return (
    <div className="ga-form-row">
      <label><span>Access from</span><input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required /></label>
      <label><span>Access until</span><input type="datetime-local" value={end} min={start} onChange={(e) => setEnd(e.target.value)} required /></label>
    </div>
  );
}

/** `path`: where guests of this demo or folder are added. `place`: what they can open, in words. */
function GuestForm({ path, place, onCancel, onSaved }: { path: string; place: string; onCancel: () => void; onSaved: (c: Cred) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [start, setStart] = useState(() => toLocalInput(new Date()));
  const [end, setEnd] = useState(() => toLocalInput(new Date(Date.now() + 7 * DAY)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const b = await api<{ guest: Guest; password: string }>(path,
        jsonInit("POST", { name, email, startsAt: fromLocalInput(start), endsAt: fromLocalInput(end) }));
      onSaved({ title: `${b.guest.name} can open ${place} from ${fmt(b.guest.startsAt)} to ${fmt(b.guest.endsAt)}`, email: b.guest.email, password: b.password });
    } catch (err) { setError(err instanceof Error ? err.message : "Could not add the guest."); setBusy(false); }
  };

  return (
    <form className="ga-form ga-guest-form" onSubmit={submit}>
      <div className="ga-form-row">
        <label><span>Guest name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} /></label>
        <label><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      </div>
      <WindowInputs start={start} end={end} setStart={setStart} setEnd={setEnd} />
      {error && <p className="ga-error" role="alert">{error}</p>}
      <div className="ga-actions">
        <button type="submit" className="ga-btn ga-btn-primary" disabled={busy}><UserPlus size={14} />{busy ? "Adding…" : "Add guest"}</button>
        <button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function GuestRow({ guest, path, place, onChanged, onCredentials, onError }: { guest: Guest; path: string; place: string; onChanged: () => void; onCredentials: (c: Cred) => void; onError: (m: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState(() => toLocalInput(new Date(guest.startsAt)));
  const [end, setEnd] = useState(() => toLocalInput(new Date(guest.endsAt)));
  const [busy, setBusy] = useState(false);
  const status = guestStatus(guest);

  const saveWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { await api(path, jsonInit("PATCH", { startsAt: fromLocalInput(start), endsAt: fromLocalInput(end) })); setEditing(false); onChanged(); }
    catch (err) { onError(err instanceof Error ? err.message : "Could not update the guest."); }
    setBusy(false);
  };
  const newPassword = async () => {
    if (!window.confirm(`Give ${guest.name} a new password? The old one stops working.`)) return;
    try {
      const b = await api<{ password: string }>(path, jsonInit("PATCH", { resetPassword: true }));
      onCredentials({ title: `New password for ${guest.name}`, email: guest.email, password: b.password! });
    } catch (err) { onError(err instanceof Error ? err.message : "Could not reset the password."); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove ${guest.name} (${guest.email}) from ${place}? They lose access straight away.`)) return;
    try { await api(path, { method: "DELETE" }); onChanged(); }
    catch (err) { onError(err instanceof Error ? err.message : "Could not remove the guest."); }
  };

  return (
    <li className="ga-guest">
      <div className="ga-guest-row">
        <span className="ga-row-main">
          <strong>{guest.name}</strong>
          <span className="ga-muted ga-small">{guest.email}</span>
          <span className="ga-small ga-guest-window"><CalendarClock size={12} aria-hidden="true" />{fmt(guest.startsAt)} → {fmt(guest.endsAt)}</span>
        </span>
        <span className={`ga-status ga-status-${status.key}`}>{status.label}</span>
      </div>
      <div className="ga-guest-actions">
        <button type="button" className="ga-link-btn" onClick={() => setEditing(!editing)}>{editing ? <X size={12} /> : <CalendarClock size={12} />}{editing ? "Close" : "Change dates"}</button>
        <button type="button" className="ga-link-btn" onClick={newPassword}><RotateCcw size={12} />New password</button>
        <button type="button" className="ga-link-btn ga-link-danger" onClick={remove}><Trash2 size={12} />Remove</button>
      </div>
      {editing && (
        <form className="ga-form ga-guest-form" onSubmit={saveWindow}>
          <WindowInputs start={start} end={end} setStart={setStart} setEnd={setEnd} />
          <div><button type="submit" className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Saving…" : "Save dates"}</button></div>
        </form>
      )}
    </li>
  );
}
