"use client";

import type { DragEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarClock, FolderKanban } from "lucide-react";
import { Ring, rise } from "@/components/admin/motion";
import { ProjectIcon } from "@/components/admin/project-icon";
import { FolderSelect, PROJECT_DRAG, type FolderItem } from "@/components/admin/project-folders";
import { Bar, Due, Status, Team, site, type Project } from "@/components/admin/workspace-shared";
import { formatDate } from "@/lib/format";

export type Filing = { folders: FolderItem[]; onMove: (projectId: number, folderId: number | null) => void; /** whether the viewer may edit this project */ may: (p: Project) => boolean };

/** Makes a project card draggable onto a folder (only when the viewer can file projects). */
const dragProps = (p: Project, filing?: Filing) => filing?.may(p) ? { draggable: true, onDragStart: (e: DragEvent<HTMLElement>) => { e.dataTransfer.setData(PROJECT_DRAG, String(p.id)); e.dataTransfer.setData("text/plain", p.title); e.dataTransfer.effectAllowed = "move"; } } : {};

export function ProjectRows({ projects, filing }: { projects: Project[]; filing?: Filing }) {
  if (!projects.length) return <div className="ga-empty gx-rise"><FolderKanban size={28} /><p>No projects found.</p></div>;
  return (
    <div className="gp-list">
      {projects.map((p, i) => (
        <article className={`gp-row gx-project-row gx-rise ${filing?.may(p) ? "gx-draggable" : ""}`} style={rise(i)} key={p.id} {...dragProps(p, filing)}>
          <span className="gp-project-icon gx-icon-sm"><ProjectIcon icon={p.icon} /></span>
          <div className="gx-row-main"><Link href={`/admin/projects/${p.id}`}><strong>{p.title}</strong></Link><small>{p.client_name} · {p.slug}</small></div>
          <Status value={p.status} />
          <div className="gx-row-progress"><span>{p.progress == null ? "No tasks yet" : `${p.progress}%`}</span><Bar value={p.progress ?? 0} /></div>
          <span className="gx-row-due"><span className="ga-muted ga-small">{formatDate(p.due_date)}</span>{p.due_date && p.status !== "COMPLETED" && p.status !== "CANCELLED" && <Due value={p.due_date} />}</span>
          <Team team={p.team} />
          <span className="gp-chips gx-row-links">{filing?.may(p) && <FolderSelect projectId={p.id} title={p.title} value={p.folder_id ?? null} folders={filing.folders} onMove={filing.onMove} />}{p.staging_url && site(p.staging_url, "Staging")}{p.production_url && site(p.production_url, "Live")}</span>
        </article>
      ))}
    </div>
  );
}

export function ProjectCards({ projects, filing }: { projects: Project[]; filing?: Filing }) {
  if (!projects.length) return <div className="ga-empty gx-rise"><FolderKanban size={28} /><p>No projects found.</p></div>;
  return (
    <div className="gp-project-grid">
      {projects.map((p, i) => (
        <article className={`gp-project-tile gx-glass gx-rise gx-shine ${filing?.may(p) ? "gx-draggable" : ""}`} style={rise(i)} key={p.id} {...dragProps(p, filing)}>
          <div className="gp-project-tile-top"><span className="gp-project-icon"><ProjectIcon icon={p.icon} /></span><Status value={p.status} /></div>
          <div className="gx-tile-body">
            <div className="gp-project-tile-main"><Link href={`/admin/projects/${p.id}`} className="gp-project-tile-title">{p.title}</Link><p>{p.client_name}</p></div>
            <Ring value={p.progress} size={58} label={`${p.title} progress`} />
          </div>
          <div className="gp-project-tile-progress"><span><span>{p.task_count} {p.task_count === 1 ? "task" : "tasks"}</span>{p.done_count != null && <span>{p.done_count} done</span>}</span></div>
          <div className="gp-project-tile-footer"><span className="gx-tile-due"><CalendarClock size={13} />{formatDate(p.due_date)}</span><Team team={p.team} /></div>
          {filing?.may(p) && <div className="gx-tile-folder"><FolderSelect projectId={p.id} title={p.title} value={p.folder_id ?? null} folders={filing.folders} onMove={filing.onMove} /></div>}
          <div className="gp-project-tile-links"><Link href={`/admin/projects/${p.id}`}>Open project <ArrowUpRight size={14} /></Link>{p.staging_url && site(p.staging_url, "Staging")}{p.production_url && site(p.production_url, "Live")}</div>
        </article>
      ))}
    </div>
  );
}
