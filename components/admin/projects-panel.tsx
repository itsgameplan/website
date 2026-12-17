"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FolderKanban, LayoutGrid, List, Plus, Search, X } from "lucide-react";
import type { AppUser } from "@/lib/permissions";
import { NO_PROJECT_FILTERS, hasProjectFilters, isGroupedView, lastPage, parseProjectsQuery, projectsApiQuery, projectsUrlParams, type ProjectFilters } from "@/lib/admin-queries";
import { rise } from "@/components/admin/motion";
import { FolderBar, FolderCards, type FolderFilter, type Folders } from "@/components/admin/project-folders";
import { ArchivedProjects } from "@/components/admin/archived-projects";
import { ProjectCards, ProjectRows } from "@/components/admin/project-cards";
import { setUrlParams } from "@/components/admin/url-state";
import { ErrorLine, Head, STATUSES, api, canCreate, json, statusLabel, useLoad, type Project } from "@/components/admin/workspace-shared";

const same = (a: ProjectFilters, b: ProjectFilters) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The Projects list. Every filter lives in the address (search, status, sort, teammate, dates, folder, view, page, overdue),
 * so a refresh, a shared link or a link from the dashboard (?status=ACTIVE, ?overdue=1) shows the same list.
 * `initialQuery` is the address the server rendered `initial` for.
 */
export function ProjectsPanel({ user, initial, initialFolders, initialQuery }: { user: AppUser; initial?: { projects: Project[]; total: number }; initialFolders?: Folders; initialQuery?: Record<string, string> }) {
  const searchParams = useSearchParams();
  const filters = parseProjectsQuery(Object.fromEntries(searchParams.entries()));
  const [seeded] = useState(() => initialQuery === undefined || same(parseProjectsQuery(initialQuery), filters));
  const [moveError, setMoveError] = useState("");
  const folders = useLoad<Folders>("/api/admin/folders", initialFolders);

  const go = (changes: Partial<ProjectFilters>) => setUrlParams(projectsUrlParams({ ...parseProjectsQuery(Object.fromEntries(new URLSearchParams(window.location.search))), ...changes }));

  // the search box types freely; the address follows after a short pause (and the box follows the address when it changes elsewhere)
  const [text, setText] = useState(filters.search);
  const [urlSearch, setUrlSearch] = useState(filters.search);
  if (urlSearch !== filters.search) { setUrlSearch(filters.search); if (text.trim() !== filters.search) setText(filters.search); }
  useEffect(() => {
    if (text === filters.search) return;
    const timer = window.setTimeout(() => go({ search: text.trim(), page: 1 }), 250);
    return () => window.clearTimeout(timer);
  });

  const grouped = isGroupedView(filters, Boolean(folders.data?.folders.some((f) => f.count > 0)));
  const path = `/api/admin/projects?${projectsApiQuery(filters, grouped)}`;
  const { data, error, loading, reload } = useLoad<{ projects: Project[]; total: number }>(path, seeded ? initial : undefined);
  const pages = lastPage(data?.total ?? 0);
  const filtered = hasProjectFilters(filters);

  // a page beyond the last (a stale link, or projects removed meanwhile) goes back to the last one
  const lastKnown = useRef(0);
  useEffect(() => {
    if (!data || loading || filters.page <= pages || lastKnown.current === pages) return;
    lastKnown.current = pages;
    setUrlParams(projectsUrlParams({ ...filters, page: pages }));
  });

  // file a project under a folder (drag and drop, or the folder menu on its card); the server checks edit rights
  const move = async (projectId: number, folderId: number | null) => {
    setMoveError("");
    try { await api(`/api/admin/projects/${projectId}/folder`, json("PUT", { folderId })); reload(); folders.reload(); }
    catch (err) { setMoveError((err as Error).message); }
  };
  const filing = canCreate(user) && folders.data ? { folders: folders.data.folders, onMove: move, may: (p: Project) => user.role !== "PROJECT_MANAGER" || p.team.some((m) => m.id === user.id && m.can_edit) } : undefined;
  const clear = () => { setText(""); setUrlParams(projectsUrlParams({ ...NO_PROJECT_FILTERS, view: filters.view, folder: filters.folder })); };
  const pick = (folder: FolderFilter) => go({ folder, page: 1 });
  const refresh = () => { folders.reload(); reload(); };
  const empty = data && !data.projects.length && !grouped;

  return (
    <section className="ga-pad gx-page">
      <Head title="Projects" action={canCreate(user) ? <Link className="ga-btn ga-btn-primary gx-glow" href={filters.folder && filters.folder !== "none" ? `/admin/projects/new?folder=${filters.folder}` : "/admin/projects/new"}><Plus size={15} />New project</Link> : undefined} />
      <div className="gx-toolbar gx-glass gx-rise" style={rise(1)}>
        <label className="ga-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search projects" placeholder="Search project or client" value={text} onChange={(e) => setText(e.target.value)} /></label>
        <select aria-label="Status" value={filters.status} onChange={(e) => go({ status: e.target.value, page: 1 })}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
        <select aria-label="Sort" value={filters.sort} onChange={(e) => go({ sort: e.target.value, page: 1 })}><option value="updated">Recently updated</option><option value="due">Due date</option><option value="title">Title</option><option value="status">Status</option></select>
        <select aria-label="Teammate" value={filters.memberId} onChange={(e) => go({ memberId: e.target.value, page: 1 })}><option value="">Any teammate</option><option value={user.id}>Assigned to me</option>{filters.memberId && filters.memberId !== user.id && <option value={filters.memberId}>Selected teammate</option>}</select>
        <label className="gp-date-field">Due from<input type="date" value={filters.dueFrom} max={filters.dueTo || undefined} onChange={(e) => go({ dueFrom: e.target.value, page: 1 })} /></label>
        <label className="gp-date-field">Due to<input type="date" value={filters.dueTo} min={filters.dueFrom || undefined} onChange={(e) => go({ dueTo: e.target.value, page: 1 })} /></label>
        <div className="gp-view-switch" role="group" aria-label="Project view">
          <button type="button" aria-pressed={filters.view === "cards"} onClick={() => go({ view: "cards" })}><LayoutGrid size={16} aria-hidden="true" /> Cards</button>
          <button type="button" aria-pressed={filters.view === "list"} onClick={() => go({ view: "list" })}><List size={16} aria-hidden="true" /> List</button>
        </div>
      </div>
      {(filters.overdue || filtered) && <div className="gp-active-filters" role="group" aria-label="Active filters">
        {filters.overdue && <button type="button" className="gp-pill gp-filter-chip" onClick={() => go({ overdue: false, page: 1 })} aria-label="Clear the Overdue filter">Overdue <X size={13} aria-hidden="true" /></button>}
        <button type="button" className="ga-btn ga-btn-ghost" onClick={clear}>Clear filters</button>
      </div>}
      <FolderBar data={folders.data} active={filters.folder as FolderFilter} onPick={pick} onMove={move} onChanged={refresh} canManage={canCreate(user)} />
      <div aria-live="polite"><ErrorLine message={error || moveError || folders.error} /></div>
      {grouped && folders.data && (
        <FolderCards folders={folders.data.folders} onOpen={pick} onMove={move} onChanged={refresh} canManage={canCreate(user)} itemHref={(id) => `/admin/projects/${id}`} />
      )}
      {grouped && data && data.projects.length > 0 && <h2 className="gx-fcards-rest">Not in a folder</h2>}
      {empty ? <div className="ga-empty gx-rise" role="status"><FolderKanban size={28} aria-hidden="true" />
        {filtered || filters.folder
          ? <><p>No projects match {filtered ? "these filters" : "this folder"}.</p>{filtered && <button type="button" className="ga-btn ga-btn-ghost" onClick={clear}>Clear filters</button>}</>
          : <><p>No projects yet.</p>{canCreate(user) && <Link className="ga-btn ga-btn-primary" href="/admin/projects/new">Create the first project</Link>}</>}
      </div> : (
        <div className="gx-results" aria-busy={loading} key={`${filters.view}-${filters.folder}-${data?.projects.map((p) => p.id).join(",")}`}>
          {!data || (grouped && !data.projects.length) ? null : filters.view === "list" ? <ProjectRows projects={data.projects} filing={filing} /> : <ProjectCards projects={data.projects} filing={filing} />}
        </div>
      )}
      <div className="ga-pager"><span className="ga-muted">{data?.total || 0} projects</span><div className="ga-actions"><button type="button" className="ga-btn ga-btn-ghost" disabled={filters.page <= 1} onClick={() => go({ page: filters.page - 1 })}>Previous</button><span className="ga-muted">Page {Math.min(filters.page, pages)} of {pages}</span><button type="button" className="ga-btn ga-btn-ghost" disabled={filters.page >= pages} onClick={() => go({ page: filters.page + 1 })}>Next</button></div></div>
      {(user.role === "OWNER" || user.role === "ADMIN") && <ArchivedProjects onRestored={refresh} />}
    </section>
  );
}
