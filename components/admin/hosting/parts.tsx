"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import type { Demo } from "@/lib/demos";
import { hostingStatus, type HostingStatus, type HostingView } from "@/lib/hosting/view";

/** Small pieces shared by every place that shows a demo. */

/** The address people can open now, or null. A deployed demo has none until it is online, or while it is closed. */
export const openAddress = (d: Pick<Demo, "url" | "hosting" | "archivedAt">) =>
  d.url && (!d.hosting || (!d.archivedAt && (d.hosting.state === "ACTIVE" || d.hosting.state === "DISCONNECTED"))) ? d.url : null;

/** Never says "private" about an address that opens without signing in. */
export const privacyLabel = (h: HostingView) => (h.visibility === "PUBLIC" ? "Public" : h.exposed ? "Open to anyone" : "Private");

/** Hosting that is being removed, or is gone, can no longer be changed. */
export const hostingGone = (h: HostingView) => h.state === "DELETING" || h.state === "DELETED";
export const canRetry = (d: Demo) => d.hosting?.latest?.status === "FAILED" && d.hosting.state === "ACTIVE" && !d.archivedAt;

export function DemoAddress({ url }: { url: string | null }) {
  return url
    ? <a className="ga-demo-link" href={url} target="_blank" rel="noopener noreferrer">{url.replace(/^https?:\/\//, "").replace(/\/$/, "")}<ExternalLink size={13} aria-hidden="true" /></a>
    : <span className="ga-muted ga-small">Not online</span>;
}

export function CopyLink({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked: the link is still on the page */ }
  };
  return <button type="button" className="ga-link-btn" onClick={copy} aria-label={`${copied ? "Copied" : "Copy link"}: ${title}`}>{copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}<span role="status">{copied ? "Copied" : "Copy link"}</span></button>;
}

const TONES: Record<HostingStatus["key"], string> = { live: "active", working: "scheduled", off: "expired", failed: "failed", warn: "warn" };
export const StatusChip = ({ tone, children }: { tone: HostingStatus["key"]; children: string }) => <span className={`ga-status ga-status-${TONES[tone]}`}>{children}</span>;

/** The status of a deployed demo in one line, and what to know about it. */
export function HostingStatusLine({ hosting, archived }: { hosting: HostingView; archived: boolean }) {
  const status = hostingStatus(hosting, archived);
  return (
    <div className="gx-host-status" role="status">
      <p><StatusChip tone={status.key}>{status.label}</StatusChip>{!hostingGone(hosting) && <span className="ga-muted ga-small">{privacyLabel(hosting)}</span>}</p>
      {status.note && <p className={`ga-small ${status.key === "failed" ? "gx-host-bad" : "ga-muted"}`}>{status.note}</p>}
    </div>
  );
}

/** "a1b2c3d Fix the header", linked to GitHub. */
export function CommitLine({ hosting, commit, message }: { hosting: HostingView; commit: string | null; message: string }) {
  if (!commit) return <span>{message || "Newest commit"}</span>;
  return <span className="gx-commit"><a className="gx-link" href={`${hosting.repositoryUrl}/commit/${commit}`} target="_blank" rel="noopener noreferrer" aria-label={`Commit ${commit.slice(0, 7)} on GitHub`}><code>{commit.slice(0, 7)}</code></a> {message.split("\n")[0]}</span>;
}
