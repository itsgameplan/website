"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, ExternalLink, Pencil } from "lucide-react";
import type { AppUser } from "@/lib/permissions";
import { ClientContacts } from "@/components/admin/client-contacts";
import { ProjectFinancePanel } from "@/components/admin/project-finance-panel";
import { ProjectIcon, ProjectIconPicker } from "@/components/admin/project-icon";
import { TaskBoard } from "@/components/admin/task-board";
import { MilestonePanel } from "@/components/admin/milestone-panel";
import { CountUp, Ring, rise } from "@/components/admin/motion";
import { useIntelligenceStatus } from "@/components/admin/intelligence/integrations-settings";
import { CommunicationsTab } from "@/components/admin/intelligence/communications-tab";
import { ProjectDemos } from "@/components/admin/project-demos";
import { Discussion } from "@/components/admin/project-discussion";
import { Documents } from "@/components/admin/project-documents";
import type { Folders } from "@/components/admin/project-folders";
import { nextUrl } from "@/components/admin/url-state";
import { dueDay } from "@/components/admin/task-board-logic";
import { changedFields } from "@/components/admin/task-board-logic";
import { ErrorLine, Due, STATUSES, Status, api, canFinance, initials, json, site, statusLabel, useLoad, type Detail, type Project } from "@/components/admin/workspace-shared";
import { formatDate, humanize } from "@/lib/format";

type Tab = "overview" | "tasks" | "discussion" | "documents" | "financials" | "activity" | "communications" | "demos";

/** the client who did something (client-portal activity has no staff actor) */
const clientName = (meta: unknown) => (meta && typeof meta === "object" && typeof (meta as { client?: unknown }).client === "string" ? (meta as { client: string }).client : null);
const TAB_LABELS: Record<Tab, string> = { overview: "Overview", tasks: "Tasks & Milestones", discussion: "Discussion", documents: "Documents", financials: "Financials", activity: "Activity", communications: "Communications", demos: "Demos" };
const isTab = (value: string | null): value is Tab => value !== null && Object.hasOwn(TAB_LABELS, value);
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const PRIORITIES = [["LOW", "Low"], ["NORMAL", "Normal"], ["HIGH", "High"]] as const;

/** The tabs this person can see; a requested tab that is hidden (or unknown) falls back to Overview. */
export function visibleTab(requested: string | null, tabs: Tab[]): Tab { return isTab(requested) && tabs.includes(requested) ? requested : "overview"; }

export function ProjectDetailPanel({ id, user, initial }: { id: string; user: AppUser; initial?: Detail }) {
  const { data, error, loading, reload } = useLoad<Detail>(`/api/admin/projects/${id}`, initial);
  const requested = useSearchParams().get("tab");
  const [message, setMessage] = useState("");
  const intel = useIntelligenceStatus();
  const intelOn = intel ? Boolean(intel.enabled) : requested === "communications"; // Communications tab once the feature is switched on
  const tabButtons = useRef<Record<string, HTMLButtonElement | null>>({});
  const mutate = async (path: string, method: string, body: unknown) => { setMessage(""); try { await api(path, json(method, body)); reload(); return true; } catch (err) { setMessage((err as Error).message); return false; } };
  // the Intelligence subtab is gone for now: notifications that point at it open the same suggestions on the Intelligence page
  useEffect(() => { if (requested === "intelligence") window.location.replace(`/admin/intelligence?tab=pending&project=${id}`); }, [requested, id]);
  if (loading && !data) return null;
  if (!data) return <section className="ga-pad"><ErrorLine message={error || "Project unavailable."} /></section>;
  const p = data.project;
  const projectFinanceAccess = canFinance(user) || (user.role === "PROJECT_MANAGER" && Boolean(data.members.find((m) => m.id === user.id)?.can_view_finance));
  const canEditProject = user.role === "OWNER" || user.role === "ADMIN" || (user.role === "PROJECT_MANAGER" && Boolean(data.members.find((m) => m.id === user.id)?.can_edit));
  const admin = user.role === "OWNER" || user.role === "ADMIN";
  const done = data.tasks.filter((t) => t.status === "DONE").length;
  const open = data.tasks.length - done;
  const tabs = (Object.keys(TAB_LABELS) as Tab[]).filter((t) => (t !== "financials" || projectFinanceAccess) && (t !== "communications" || intelOn) && (t !== "demos" || data.demo_links > 0 || requested === "demos"));
  const tab = visibleTab(requested, tabs);
  // a tab change is a new history entry (Back returns to the previous tab); the old #hash belongs to the old tab
  const openTab = (next: Tab) => {
    const url = nextUrl(window.location.href, { tab: next === "overview" ? null : next }).replace(/#.*$/, "");
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.pushState(null, "", url);
  };
  // arrow keys move between the tabs
  const onTabKey = (event: React.KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const target = tabs[(index + step + tabs.length) % tabs.length];
    openTab(target); tabButtons.current[target]?.focus();
  };
  return (
    <section className="ga-pad gx-page">
      <header className="gx-project-hero gx-glass gx-rise">
        <span className="gp-project-icon gx-icon-lg"><ProjectIcon icon={p.icon} /></span>
        <div className="gx-project-hero-main">
          <p className="ga-label"><Link href="/admin/projects" className="gx-crumb">Projects</Link> / {p.slug}</p>
          <h1>{p.title}</h1>
          <p className="ga-muted">{p.client_name} · <Status value={p.status} /> {p.due_date && <> · Due {formatDate(p.due_date)} {p.status !== "COMPLETED" && p.status !== "CANCELLED" && <Due value={p.due_date} />}</>}</p>
        </div>
        <div className="gx-project-hero-side">
          <Ring value={p.progress} size={92} stroke={8} />
          <div className="gx-mini-stats"><span><strong><CountUp value={open} /></strong>open</span><span><strong><CountUp value={done} /></strong>done</span><span><strong><CountUp value={data.milestones.length} /></strong>milestones</span></div>
          <div className="ga-actions">{site(p.staging_url, "Staging")}{site(p.production_url, "Production")}</div>
        </div>
      </header>
      <nav className="gp-tabs gx-segment gx-rise" style={rise(1)} aria-label="Project sections">
        {tabs.map((t, index) => <button type="button" key={t} ref={(node) => { tabButtons.current[t] = node; }} className={`ga-tab ${tab === t ? "is-on" : ""}`} aria-current={tab === t ? "page" : undefined} aria-pressed={tab === t} onKeyDown={(event) => onTabKey(event, index)} onClick={() => openTab(t)}>{TAB_LABELS[t]}</button>)}
      </nav>
      <div aria-live="polite"><ErrorLine message={message} /></div>
      <div className="gx-tab-panel" key={tab}>
        {tab === "overview" && <Overview id={id} project={p} data={data} user={user} canEdit={canEditProject} admin={admin} reload={reload} onSave={(values) => mutate(`/api/admin/projects/${id}`, "PATCH", values)} onError={setMessage} />}
        {tab === "tasks" && <>
          <TaskBoard projectId={id} tasks={data.tasks} members={data.members} milestones={data.milestones} userId={user.id} canEdit={canEditProject} onChange={reload} />
          <MilestonePanel projectId={id} milestones={data.milestones} tasks={data.tasks} canEdit={canEditProject} onChange={reload} />
        </>}
        {tab === "discussion" && <Discussion id={id} members={data.members} user={user} />}
        {tab === "documents" && <Documents id={id} members={data.members} user={user} />}
        {tab === "financials" && projectFinanceAccess && <ProjectFinancePanel id={id} readOnly={user.role === "PROJECT_MANAGER"} />}
        {tab === "communications" && <CommunicationsTab projectId={id} />}
        {tab === "demos" && <ProjectDemos id={id} canLink={admin} cards onChanged={reload} />}
        {tab === "activity" && <div className="gp-section gx-glass"><ol className="gx-timeline">{data.activity.map((a) => <li key={a.id}><div><strong>{humanize(a.action)}</strong><small>{a.actor_name || (clientName(a.metadata) ? `${clientName(a.metadata)} (client)` : "Former member")} · {formatDate(a.created_at)}</small></div></li>)}</ol>{!data.activity.length && <p className="gx-empty-line">No activity yet.</p>}</div>}
      </div>
    </section>
  );
}

/* ───────────── overview ───────────── */

function Fact({ label, children }: { label: string; children: ReactNode }) { return <div><dt>{label}</dt><dd>{children}</dd></div>; }

function Overview({ id, project: p, data, user, canEdit, admin, reload, onSave, onError }: {
  id: string; project: Project; data: Detail; user: AppUser; canEdit: boolean; admin: boolean; reload: () => void;
  onSave: (values: Record<string, string>) => Promise<boolean>; onError: (message: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const stop = () => { setEditing(false); queueMicrotask(() => editButton.current?.focus()); };
  const link = (url: string | null) => url ? <a href={url} target="_blank" rel="noopener noreferrer">{url.replace(/^https?:\/\//, "")} <ExternalLink size={12} aria-hidden="true" /></a> : "—";
  return <div className="gp-overview">
    <section className="gp-section gx-glass" aria-labelledby="gp-about">
      <header className="gp-section-head"><h2 id="gp-about">About</h2>{canEdit && !editing && <button ref={editButton} type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditing(true)}><Pencil size={14} aria-hidden="true" /> Edit project</button>}</header>
      {editing
        ? <ProjectEditForm project={p} onCancel={stop} onSave={async (values) => { if (await onSave(values)) stop(); }} />
        : <>
          <p className="gp-description">{p.description || <span className="ga-muted">No description yet.</span>}</p>
          <dl className="gp-facts">
            <Fact label="Client">{p.client_name}</Fact>
            <Fact label="Status"><Status value={p.status} /></Fact>
            <Fact label="Priority">{titleCase(p.priority.toLowerCase())}</Fact>
            <Fact label="Start">{formatDate(p.start_date ?? null)}</Fact>
            <Fact label="Due">{formatDate(p.due_date)} {p.due_date && p.status !== "COMPLETED" && p.status !== "CANCELLED" && <Due value={p.due_date} />}</Fact>
            <Fact label="Tasks">{data.tasks.length - data.tasks.filter((t) => t.status === "DONE").length} open · {data.tasks.filter((t) => t.status === "DONE").length} done</Fact>
            <Fact label="Staging">{link(p.staging_url)}</Fact>
            <Fact label="Production">{link(p.production_url)}</Fact>
          </dl>
        </>}
    </section>
    <TeamSection id={id} data={data} user={user} canEdit={canEdit} reload={reload} onError={onError} />
    {admin && <ProjectDemos id={id} canLink onChanged={reload} />}
    <ClientContacts id={id} canEdit={canEdit} />
    {canEdit && <ArchiveZone id={id} title={p.title} onError={onError} />}
  </div>;
}

function TeamSection({ id, data, user, canEdit, reload, onError }: { id: string; data: Detail; user: AppUser; canEdit: boolean; reload: () => void; onError: (message: string) => void }) {
  const [removing, setRemoving] = useState<string | null>(null);
  const remove = async (m: { id: string; name: string }) => {
    if (!confirm(`Remove ${m.name} from this project? Tasks assigned to them stay assigned.`)) return;
    setRemoving(m.id);
    try { await api(`/api/admin/projects/${id}/members/${m.id}`, { method: "DELETE" }); reload(); } catch (err) { onError((err as Error).message); } finally { setRemoving(null); }
  };
  return <section className="gp-section gx-glass" aria-labelledby="gp-team">
    <header className="gp-section-head"><h2 id="gp-team">Team</h2></header>
    {data.members.length
      ? <ul className="gp-team-list">{data.members.map((m) => <li key={m.id} className="gp-pill gx-member"><span className="gp-avatar" aria-hidden="true">{initials(m.name)}</span>{m.name}{canEdit && <button type="button" aria-label={`Remove ${m.name}`} className="gp-remove" disabled={removing === m.id} onClick={() => remove(m)}>×</button>}</li>)}</ul>
      : <p className="ga-muted">No one is on this project yet.</p>}
    {canEdit && <TeamForm id={id} user={user} current={data.members} onDone={reload} />}
  </section>;
}

function TeamForm({ id, user, current, onDone }: { id: string; user: AppUser; current: Detail["members"]; onDone: () => void }) {
  const { data } = useLoad<{ members: { id: string; name: string; role: string }[] }>("/api/admin/staff");
  const [error, setError] = useState(""); const [picked, setPicked] = useState(""); const [busy, setBusy] = useState(false);
  const admin = user.role === "OWNER" || user.role === "ADMIN";
  // edit and finance grants only apply to project managers; everyone else's access comes from their role
  const pm = data?.members.find((m) => m.id === picked)?.role === "PROJECT_MANAGER";
  // someone already on the team: the boxes show what they have now, so changing one right keeps the other
  const existing = current.find((m) => m.id === picked);
  const roleNote: Record<string, string> = { OWNER: "Owner", ADMIN: "Admin", PROJECT_MANAGER: "Project manager", FINANCE: "Finance", MEMBER: "Member" };
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget; const fields = Object.fromEntries(new FormData(form));
    setBusy(true); setError("");
    try {
      await api(`/api/admin/projects/${id}/members`, json("POST", { userId: fields.userId, ...(pm ? { canEdit: fields.canEdit === "on", ...(admin ? { canViewFinance: fields.canViewFinance === "on" } : {}) } : {}) }));
      setPicked(""); form.reset(); onDone();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <form className="gp-inline" onSubmit={submit}>
    <select name="userId" aria-label="Team member" required value={picked} onChange={(e) => setPicked(e.target.value)}><option value="">Add a member</option>{data?.members.map((m) => <option key={m.id} value={m.id}>{m.name} · {roleNote[m.role] ?? m.role}</option>)}</select>
    {pm && <label><input key={picked} name="canEdit" type="checkbox" defaultChecked={existing?.can_edit} /> Can edit project</label>}
    {pm && admin && <label><input key={picked} name="canViewFinance" type="checkbox" defaultChecked={existing?.can_view_finance} /> Can view finance</label>}
    <button className="ga-btn ga-btn-primary" disabled={busy || !picked}>{busy ? "Saving…" : existing ? "Update access" : "Add to team"}</button>
    <div aria-live="polite"><ErrorLine message={error} /></div>
  </form>;
}

/** One form for everything about the project, including its status; what was typed stays when a save fails. */
function ProjectEditForm({ project, onSave, onCancel }: { project: Project; onSave: (values: Record<string, string>) => Promise<void>; onCancel: () => void }) {
  const folders = useLoad<Folders>("/api/admin/folders");
  const [opened] = useState({
    title: project.title, clientName: project.client_name, description: project.description ?? "", status: project.status, priority: project.priority,
    startDate: dueDay(project.start_date) ?? "", dueDate: dueDay(project.due_date) ?? "", folderId: project.folder_id ? String(project.folder_id) : "",
    stagingUrl: project.staging_url ?? "", productionUrl: project.production_url ?? "",
  });
  const [form, setForm] = useState(opened);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (name: keyof typeof form) => (event: { target: { value: string } }) => setForm((f) => ({ ...f, [name]: event.target.value }));
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (form.startDate && form.dueDate && form.dueDate < form.startDate) return setError("The due date can't be before the start date.");
    const icon = new FormData(e.currentTarget).get("icon");
    const changes = { ...changedFields(opened, form), ...(icon && String(icon) !== project.icon ? { icon: String(icon) } : {}) };
    if (!Object.keys(changes).length) return onCancel();
    setBusy(true); setError("");
    try { await onSave(changes); }
    finally { setBusy(false); }
  }
  return <form className="gp-form gp-edit-form" onSubmit={submit}>
    <label>Title<input value={form.title} onChange={set("title")} required maxLength={160} /></label>
    <label>Client<input value={form.clientName} onChange={set("clientName")} required maxLength={160} /></label>
    <label className="gp-wide">Description<textarea value={form.description} onChange={set("description")} rows={4} maxLength={5000} /></label>
    <div className="gp-form-pair">
      <label>Status<select value={form.status} onChange={set("status")}>{STATUSES.map((s) => <option key={s} value={s}>{titleCase(statusLabel(s))}</option>)}</select></label>
      <label>Priority<select value={form.priority} onChange={set("priority")}>{PRIORITIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Start date<input type="date" value={form.startDate} onChange={set("startDate")} max={form.dueDate || undefined} /></label>
      <label>Due date<input type="date" value={form.dueDate} onChange={set("dueDate")} min={form.startDate || undefined} /></label>
    </div>
    <label>Folder<select value={form.folderId} onChange={set("folderId")}><option value="">No folder</option>{folders.data?.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    <div className="gp-form-pair">
      <label>Staging URL<input type="url" value={form.stagingUrl} onChange={set("stagingUrl")} placeholder="https://" /></label>
      <label>Production URL<input type="url" value={form.productionUrl} onChange={set("productionUrl")} placeholder="https://" /></label>
    </div>
    <ProjectIconPicker key={project.icon} defaultValue={project.icon} />
    <div aria-live="polite"><ErrorLine message={error} /></div>
    <div className="gp-form-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button><button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Saving…" : "Save project"}</button></div>
  </form>;
}

/** Archiving sits apart from everyday editing: it hides the project from every list. */
function ArchiveZone({ id, title, onError }: { id: string; title: string; onError: (message: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function archive() {
    setBusy(true);
    try { await api(`/api/admin/projects/${id}`, { method: "DELETE" }); router.push("/admin/projects"); }
    catch (err) { onError((err as Error).message); setBusy(false); setConfirming(false); }
  }
  return <section className="gp-danger-zone" aria-labelledby="gp-danger">
    <div><h2 id="gp-danger">Archive project</h2><p className="ga-muted">Removes &ldquo;{title}&rdquo; from every list. Its tasks, files and history are kept, and an admin can restore it from the Projects page.</p></div>
    {confirming
      ? <span role="group" aria-label="Confirm archive"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => setConfirming(false)} disabled={busy}>Keep project</button> <button type="button" className="ga-btn ga-btn-danger" onClick={archive} disabled={busy} autoFocus>{busy ? "Archiving…" : "Yes, archive"}</button></span>
      : <button type="button" className="ga-btn ga-btn-danger" onClick={() => setConfirming(true)}><Archive size={14} aria-hidden="true" /> Archive project</button>}
  </section>;
}
