"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Inbox, ListChecks, Sparkles, TriangleAlert } from "lucide-react";
import { call } from "@/components/admin/intelligence/shared";

type Summary = { pending: number; high: number; risks: number; followups: number; unassignedMine: number };

/**
 * One /summary request per scope per page view, shared by the block and by the project tabs that only
 * need to know whether the feature is on. Resolves to null when the feature is off or anything fails,
 * so callers simply render nothing.
 */
const cache = new Map<string, { at: number; promise: Promise<Summary | null> }>();
function loadSummary(projectId?: string): Promise<Summary | null> {
  const key = projectId ?? "";
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.promise;
  const promise = call<{ summary: Summary | null }>(`/api/admin/intelligence/summary${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`)
    .then((r) => r.summary ?? null)
    .catch(() => null);
  cache.set(key, { at: Date.now(), promise });
  return promise;
}

function useSummary(projectId?: string) {
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    let live = true;
    loadSummary(projectId).then((s) => { if (live) setSummary(s); });
    return () => { live = false; };
  }, [projectId]);
  return summary;
}

/** True once the server confirmed Project Intelligence is on for this user (and project, if given). */
export function useIntelligenceOn(projectId?: string) {
  return useSummary(projectId) !== null;
}

/**
 * Compact counts for the dashboard (no projectId) or a project overview. Renders nothing until the
 * summary arrives, and nothing at all when the feature is off, so existing pages never shift when it is.
 */
export function IntelligenceBlock({ projectId }: { projectId?: string }) {
  const s = useSummary(projectId);
  if (!s) return null;
  const base = projectId ? `/admin/projects/${projectId}?tab=intelligence` : "/admin/intelligence";
  const quiet = !s.pending && !s.unassignedMine;
  return (
    <section className="gx-card gx-glass gi-block gx-rise" aria-label="Project Intelligence">
      <header className="gx-card-head">
        <span className="gx-card-icon"><Sparkles size={17} /></span>
        <h2>Project Intelligence</h2>
        <Link href={base} className="gx-push gx-link">Review <ArrowUpRight size={14} /></Link>
      </header>
      {quiet ? <p className="gx-empty-line">No AI suggestions waiting for review.</p> : (
        <ul className="gi-block-list">
          <li><Link href={base}><ListChecks size={15} aria-hidden="true" /><span>Pending review</span><strong>{s.pending}</strong></Link></li>
          {s.high > 0 && <li><Link href={base} className="is-hot"><TriangleAlert size={15} aria-hidden="true" /><span>High priority or risk</span><strong>{s.high}</strong></Link></li>}
          {s.risks > 0 && <li><Link href={projectId ? base : "/admin/intelligence?tab=risks"}><TriangleAlert size={15} aria-hidden="true" /><span>Risks and blockers</span><strong>{s.risks}</strong></Link></li>}
          {s.followups > 0 && <li><Link href={projectId ? base : "/admin/intelligence?tab=follow_ups"}><ListChecks size={15} aria-hidden="true" /><span>Follow-ups</span><strong>{s.followups}</strong></Link></li>}
          {!projectId && s.unassignedMine > 0 && <li><Link href="/admin/intelligence?tab=unassigned"><Inbox size={15} aria-hidden="true" /><span>Your unassigned mail</span><strong>{s.unassignedMine}</strong></Link></li>}
        </ul>
      )}
      <p className="gi-fine">AI suggestions change nothing until someone approves them.</p>
    </section>
  );
}
