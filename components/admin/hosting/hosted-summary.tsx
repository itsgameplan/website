"use client";

import { RotateCcw } from "lucide-react";
import type { Demo } from "@/lib/demos";
import { formatStamp } from "@/lib/format";
import { canRetry, CommitLine, HostingStatusLine } from "@/components/admin/hosting/parts";

/** The deployment on a demo's card: status, where it comes from and what is live. The rest is in the details panel. */
export function HostedSummary({ demo, busy, onRetry }: { demo: Demo; busy: boolean; onRetry: () => void }) {
  const h = demo.hosting;
  if (!h) return null;
  return (
    <div className="gx-hosted">
      <HostingStatusLine hosting={h} archived={Boolean(demo.archivedAt)} />
      {canRetry(demo) && <button type="button" className="ga-btn ga-btn-primary" onClick={onRetry} disabled={busy}><RotateCcw size={14} aria-hidden="true" />{busy ? "Starting…" : "Try again"}</button>}
      <p className="ga-muted ga-small">{h.repository} · {h.branch} · {h.framework}</p>
      {h.live && <p className="ga-muted ga-small"><CommitLine hosting={h} commit={h.live.commit} message={h.live.message} /> · {formatStamp(h.live.finishedAt ?? h.live.createdAt)}</p>}
    </div>
  );
}
