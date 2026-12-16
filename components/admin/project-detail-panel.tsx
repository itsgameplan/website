"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, ExternalLink, FileUp, Pencil } from "lucide-react";
import type { AppUser } from "@/lib/permissions";
import { ClientContacts } from "@/components/admin/client-contacts";
import { ProjectFinancePanel } from "@/components/admin/project-finance-panel";
import { ProjectIcon, ProjectIconPicker } from "@/components/admin/project-icon";
import { TaskBoard } from "@/components/admin/task-board";
import { MilestonePanel } from "@/components/admin/milestone-panel";
import { Ring, rise } from "@/components/admin/motion";
import { useIntelligenceStatus } from "@/components/admin/intelligence/integrations-settings";
import { openPlan, PlanImport } from "@/components/admin/plans/plan-import";
import { AiTab } from "@/components/admin/ai/ai-tab";
import { AiSummary } from "@/components/admin/production/project-views";
import { COMPLEXITY_INFO } from "@/lib/telemetry/classification";
import { CommunicationsTab } from "@/components/admin/intelligence/communications-tab";
import { ProjectDemos } from "@/components/admin/project-demos";
import { Discussion } from "@/components/admin/project-discussion";
import { Documents } from "@/components/admin/project-documents";
import type { Folders } from "@/components/admin/project-folders";
import { nextUrl } from "@/components/admin/url-state";
import { dueDay } from "@/components/admin/task-board-logic";
import { changedFields } from "@/components/admin/task-board-logic";
import { ActivityList, Fact, FinanceSummary, TabLink } from "@/components/admin/project-overview-cards";
import { ErrorLine, Due, Status, api, canFinance, initials, json, statusLabel, useLoad, type Detail } from "@/components/admin/workspace-shared";
import { formatDate } from "@/lib/format";
import { deploymentState, nextStatuses, SERVICE_STATUSES, type ServiceStatus } from "@/lib/project-lifecycle";
import { MANAGER_ROLES } from "@/lib/roles";

type Tab = "overview" | "tasks" | "discussion" | "documents" | "financials" | "activity" | "communications" | "demos" | "ai";

const TAB_LABELS: Record<Tab, string> = { overview: "Overview", tasks: "Tasks & Milestones", discussion: "Discussion", documents: "Documents", financials: "Financials", activity: "Activity", communications: "Communications", demos: "Demos", ai: "AI" };
const isTab = (value: string | null): value is Tab => value !== null && Object.hasOwn(TAB_LABELS, value);
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const PRIORITIES = [["LOW", "Low"], ["NORMAL", "Normal"], ["HIGH", "High"]] as const;

/** The tabs this person can see; a requested tab that is hidden (or unknown) falls back to Overview. */
export function visibleTab(requested: string | null, tabs: Tab[]): Tab { return isTab(requested) && tabs.includes(requested) ? requested : "overview"; }

export function ProjectDetailPanel({ id, user, initial }: { id: string; user: AppUser; initial?: Detail }) {
  const { data, error, loading, reload } = useLoad<Detail>(`/api/admin/projects/${id}`, initial);
  const search = useSearchParams(), requested = search.get("tab"), openedPlan = search.get("plan");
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
  const open = data.tasks.filter((t) => t.status !== "DONE").length;
  const finished = p.status === "COMPLETED" || p.status === "CANCELLED";
  const changeStatus = async (status: string) => { if (!(await mutate(`/api/admin/projects/${id}`, "PATCH", { status, expectedStatus: p.status }))) reload(); };
  const tabs = (Object.keys(TAB_LABELS) as Tab[]).filter((t) => (t !== "financials" || projectFinanceAccess) && (t !== "communications" || intelOn) && (t !== "demos" || data.demo_links > 0 || requested === "demos") && (t !== "ai" || canEditProject || Boolean(data.ai?.uses_ai)));
  const tab = visibleTab(requested, tabs);
  // a tab change is a new history entry (Back returns to the previous tab); the old #hash belongs to the old tab
  const openTab = (next: Tab) => {
    const url = nextUrl(window.location.href, { tab: next === "overview" ? null : next, plan: null, view: null }).replace(/#.*$/, "");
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
          <p className="ga-muted">{p.client_name} · {data.manager ? <>Managed by {data.manager.name}</> : "No project manager"}</p>
          <div className="gx-hero-line">
            {canEditProject ? <StatusControl status={p.status} admin={admin} openTasks={open} onSave={changeStatus} /> : <Status value={p.status} />}
            {p.due_date && !finished && <span className="ga-muted ga-small">Delivery <Due value={p.due_date} /></span>}
          </div>
        </div>
        <div className="gx-project-hero-side">
          <Ring value={p.progress} size={92} stroke={8} />
        </div>
      </header>
      <nav className="gp-tabs gx-segment gx-rise" style={rise(1)} aria-label="Project sections">
        {tabs.map((t, index) => <button type="button" key={t} ref={(node) => { tabButtons.current[t] = node; }} className={`ga-tab ${tab === t ? "is-on" : ""}`} aria-current={tab === t ? "page" : undefined} aria-pressed={tab === t} onKeyDown={(event) => onTabKey(event, index)} onClick={() => openTab(t)}>{TAB_LABELS[t]}</button>)}
      </nav>
      <div aria-live="polite"><ErrorLine message={message} /></div>
      <div className="gx-tab-panel" key={tab}>
        {tab === "overview" && <Overview id={id} data={data} user={user} canEdit={canEditProject} admin={admin} finance={projectFinanceAccess} reload={reload} openTab={openTab} onSave={(values) => mutate(`/api/admin/projects/${id}`, "PATCH", values)} onError={setMessage} />}
        {tab === "tasks" && canEditProject && openedPlan && <PlanImport projectId={id} plan={openedPlan} onApplied={reload} />}
        {tab === "tasks" && !(canEditProject && openedPlan) && <>
          {canEditProject && !finished && <div className="pl-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => openPlan("new")}><FileUp size={15} aria-hidden="true" /> Import Project Plan</button></div>}
          <TaskBoard projectId={id} tasks={data.tasks} members={data.members} milestones={data.milestones} userId={user.id} canEdit={canEditProject} onChange={reload} />
          <MilestonePanel projectId={id} milestones={data.milestones} tasks={data.tasks} canEdit={canEditProject} onChange={reload} />
        </>}
        {tab === "discussion" && <Discussion id={id} members={data.members} user={user} />}
        {tab === "documents" && <Documents id={id} members={data.members} user={user} />}
        {tab === "financials" && projectFinanceAccess && <ProjectFinancePanel id={id} readOnly={user.role === "PROJECT_MANAGER"} />}
        {tab === "communications" && <CommunicationsTab projectId={id} />}
        {tab === "ai" && <AiTab id={id} onChanged={reload} />}
        {tab === "demos" && <ProjectDemos id={id} canLink={admin} cards onChanged={reload} />}
        {tab === "activity" && <div className="gp-section gx-glass"><ActivityList items={data.activity} /></div>}
      </div>
    </section>
  );
}

/* ───────────── header ───────────── */

/**
 * The delivery status, with the moves the server allows from here. Choosing one does nothing until "Update", so moving
 * through the list with the keyboard is safe. A failed save (someone else changed it) reloads the project.
 */
function StatusControl({ status, admin, openTasks, onSave }: { status: string; admin: boolean; openTasks: number; onSave: (next: string) => Promise<void> }) {
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const select = useRef<HTMLSelectElement>(null);
  const next = nextStatuses(status, admin);
  const picked = next.find((s) => s === choice) ?? status; // a choice that is no longer possible after a reload is dropped
  if (!next.length) return <Status value={status} />;
  const save = async () => {
    const tasks = openTasks ? ` ${openTasks} ${openTasks === 1 ? "task is" : "tasks are"} still open.` : "";
    if (picked === "COMPLETED" && !confirm(`Mark this project as completed?${tasks}`)) return;
    if (picked === "CANCELLED" && !confirm(`Cancel this project?${tasks} Only an admin can reopen it.`)) return;
    setBusy(true);
    try { await onSave(picked); } finally {
      setBusy(false); setChoice("");
      setTimeout(() => select.current?.focus()); // the button that was pressed is gone
    }
  };
  return <span className="gx-status-edit">
    <Status value={status} />
    <select ref={select} aria-label="Project status" value={picked} disabled={busy} onChange={(e) => setChoice(e.target.value)}>
      <option value={status}>Change status…</option>
      {next.map((s) => <option key={s} value={s}>{titleCase(statusLabel(s))}</option>)}
    </select>
    {picked !== status && <button type="button" className="ga-btn ga-btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Update"}</button>}
  </span>;
}

/* ───────────── overview ───────────── */

const DEPLOYMENT_LABELS = { LIVE: "Live", STAGING: "On staging", NONE: "Not deployed" } as const;
const SERVICE_LABELS: Record<ServiceStatus, string> = { NONE: "None", ACTIVE: "Active", ENDED: "Ended" };

/** The first milestone that still has work, by date; the ones without a date come last. */
const nextMilestone = (milestones: Detail["milestones"]) => milestones
  .filter((m) => !m.task_count || m.done_count < m.task_count)
  .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"))[0];

function Overview({ id, data, user, canEdit, admin, finance, reload, openTab, onSave, onError }: {
  id: string; data: Detail; user: AppUser; canEdit: boolean; admin: boolean; finance: boolean; reload: () => void; openTab: (tab: Tab) => void;
  onSave: (values: Record<string, string>) => Promise<boolean>; onError: (message: string) => void;
}) {
  const p = data.project;
  const [editing, setEditing] = useState(false);
  const [more, setMore] = useState(false); // what is inside loads when it is first opened
  const editButton = useRef<HTMLButtonElement>(null);
  const stop = () => { setEditing(false); queueMicrotask(() => editButton.current?.focus()); };
  const count = (status: string) => data.tasks.filter((t) => t.status === status).length;
  const done = count("DONE"), blocked = count("BLOCKED");
  const milestone = nextMilestone(data.milestones);
  const demo = data.accepted_demo;
  const link = (url: string | null, label: string) => url && <a href={url} target="_blank" rel="noopener noreferrer">{label} <ExternalLink size={12} aria-hidden="true" /></a>;
  return <div className="gp-overview">
    <section className="gp-section gx-glass" aria-labelledby="gp-about">
      <header className="gp-section-head"><h2 id="gp-about">About</h2>{canEdit && !editing && <button ref={editButton} type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditing(true)}><Pencil size={14} aria-hidden="true" /> Edit project</button>}</header>
      {editing
        ? <ProjectEditForm data={data} onCancel={stop} onSave={async (values) => { if (await onSave(values)) stop(); }} />
        : <>
          <p className="gp-description">{p.description || <span className="ga-muted">No description yet.</span>}</p>
          <dl className="gp-facts">
            <Fact label="Start">{formatDate(p.start_date ?? null)}</Fact>
            <Fact label="Target delivery">{formatDate(p.due_date)}{data.completed_at && <small>Completed {formatDate(data.completed_at)}</small>}</Fact>
            <Fact label="Tasks">{data.tasks.length ? <>{done} done · {data.tasks.length - done} open{blocked > 0 && <small className="gx-neg">{blocked} of the open ones blocked</small>}</> : "None yet"}</Fact>
            <Fact label="Next milestone">{milestone ? <>{milestone.title}<small>{milestone.due_date ? formatDate(milestone.due_date) : "No date"}</small></> : "None"}</Fact>
            <Fact label="Priority">{titleCase(p.priority.toLowerCase())}</Fact>
            <Fact label="Ongoing service">{SERVICE_LABELS[data.service_status as ServiceStatus] ?? data.service_status}</Fact>
            <Fact label="AI in the product">{!data.ai ? <>Not classified yet{canEdit && <small><TabLink id={id} tab="ai" onOpen={() => openTab("ai")}>Classify it</TabLink></small>}</> : data.ai.uses_ai ? <TabLink id={id} tab="ai" onOpen={() => openTab("ai")}>{COMPLEXITY_INFO[data.ai.complexity!].label} complexity</TabLink> : "No"}</Fact>
            <Fact label="Deployment">{DEPLOYMENT_LABELS[deploymentState(p)]}{(p.staging_url || p.production_url) && <span className="gp-fact-links">{link(p.staging_url, "Staging")}{link(p.production_url, "Production")}</span>}</Fact>
            {demo && <Fact label="Accepted demo">{link(demo.url, demo.title) || demo.title}<small>{formatDate(demo.accepted_at)}{demo.commit && demo.repository && <> · version <a className="gx-link" href={`https://github.com/${demo.repository}/commit/${demo.commit}`} target="_blank" rel="noreferrer">{demo.commit.slice(0, 7)}</a></>}</small></Fact>}
          </dl>
        </>}
    </section>
    <TeamSection id={id} data={data} user={user} canEdit={canEdit} reload={reload} onError={onError} />
    {finance && <FinanceSummary key={p.status} id={id} onOpen={() => openTab("financials")} />}
    {data.ai?.uses_ai && <AiSummary id={id} onOpen={() => openTab("ai")} />}
    <section className="gp-section gx-glass" aria-labelledby="gp-recent">
      <header className="gp-section-head"><h2 id="gp-recent">Recent activity</h2><TabLink id={id} tab="activity" onOpen={() => openTab("activity")}>All activity</TabLink></header>
      <ActivityList items={data.activity.slice(0, 5)} />
    </section>
    <details className="gx-overview-more" onToggle={(e) => { if (e.currentTarget.open) setMore(true); }}>
      <summary>{["Client contacts", ...(admin ? ["linked demos"] : []), ...(canEdit ? ["archive"] : [])].join(", ")}</summary>
      {more && <div>
        <ClientContacts id={id} canEdit={canEdit} />
        {admin && <ProjectDemos id={id} canLink onChanged={reload} />}
        {canEdit && <ArchiveZone id={id} title={p.title} onError={onError} />}
      </div>}
    </details>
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
  const roleNote: Record<string, string> = { OWNER: "Owner", ADMIN: "Admin", PROJECT_MANAGER: "Project manager", FINANCE: "Finance", SALES: "Sales", MEMBER: "Member" };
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

/** One form for everything about the project except its status (changed in the header); what was typed stays when a save fails. */
function ProjectEditForm({ data, onSave, onCancel }: { data: Detail; onSave: (values: Record<string, string>) => Promise<void>; onCancel: () => void }) {
  const { project, manager } = data;
  const folders = useLoad<Folders>("/api/admin/folders");
  const staff = useLoad<{ members: { id: string; name: string; role: string }[] }>("/api/admin/staff");
  const managers = staff.data?.members.filter((m) => MANAGER_ROLES.includes(m.role)) ?? [];
  const [opened] = useState({
    title: project.title, clientName: project.client_name, description: project.description ?? "", managerId: manager?.id ?? "", serviceStatus: data.service_status, priority: project.priority,
    startDate: dueDay(project.start_date) ?? "", dueDate: dueDay(project.due_date) ?? "", folderId: project.folder_id ? String(project.folder_id) : "",
    stagingUrl: project.staging_url ?? "", productionUrl: project.production_url ?? "",
  });
  const [form, setForm] = useState(opened);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (name: keyof typeof form) => (event: { target: { value: string } }) => setForm((f) => ({ ...f, [name]: event.target.value }));
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (form.startDate && form.dueDate && form.dueDate < form.startDate) return setError("The target delivery can't be before the start date.");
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
      <label>Project manager<select value={form.managerId} onChange={set("managerId")}><option value="">No project manager</option>{manager && !managers.some((m) => m.id === manager.id) && <option value={manager.id}>{manager.name}</option>}{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <label>Ongoing service<select value={form.serviceStatus} onChange={set("serviceStatus")}>{SERVICE_STATUSES.map((s) => <option key={s} value={s}>{SERVICE_LABELS[s]}</option>)}</select></label>
      <label>Priority<select value={form.priority} onChange={set("priority")}>{PRIORITIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Start date<input type="date" value={form.startDate} onChange={set("startDate")} max={form.dueDate || undefined} /></label>
      <label>Target delivery<input type="date" value={form.dueDate} onChange={set("dueDate")} min={form.startDate || undefined} /></label>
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
