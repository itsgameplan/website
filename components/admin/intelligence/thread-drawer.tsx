"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, EyeOff, FolderPlus, Mail, Paperclip, Unlink, X } from "lucide-react";
import { ago, bytes, call, ErrorNote, label, OkNote, Rows, send, Tag, toneOf, useApi, when } from "@/components/admin/intelligence/shared";

export type Reason = { kind?: string; detail?: string; score?: number } | string;
export type ThreadLink = { project_id: string; project_title: string; status: string; score: number; reasons: Reason[] | null; shared: boolean; source?: string };
type Message = {
  id: string; direction: "INBOUND" | "OUTBOUND" | "INTERNAL"; from_address: string; from_name: string | null; to_addresses: string[]; cc_addresses: string[];
  subject: string; sent_at: string | null; body_text: string; attachments: { id: string; filename: string; mimeType: string; size: number | string }[];
};
type ThreadDetail = { owner: boolean; thread: { id: string; subject: string; participants: string[]; match_state: string; last_message_at: string | null }; messages: Message[]; links: ThreadLink[] };
type ProjectOption = { id: number | string; title: string; client_name?: string };

/* ───────────── projects the user can see (for assignment) ───────────── */

/** Every page of the project list: one page would leave projects out of the pickers. */
async function allProjects() {
  const all: ProjectOption[] = [];
  for (let page = 1; page <= 50; page++) {
    const r = await call<{ projects: ProjectOption[]; total: number }>(`/api/admin/projects?pageSize=100&sort=title&page=${page}`);
    all.push(...(r.projects ?? []));
    if (!r.projects?.length || all.length >= r.total) break;
  }
  return all;
}

let projectsPromise: Promise<ProjectOption[]> | null = null;
function loadProjects() {
  projectsPromise ??= allProjects()
    .catch((e) => { projectsPromise = null; throw e; });
  return projectsPromise;
}

export function useProjectOptions() {
  const [projects, setProjects] = useState<ProjectOption[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    loadProjects().then((p) => { if (live) setProjects(p); }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);
  return { projects, error };
}

/** "Matched the client domain (+40)" from whatever shape the reason was stored in. */
export const reasonText = (r: Reason) => (typeof r === "string" ? r : `${r.detail || label(r.kind || "signal")}${typeof r.score === "number" ? ` (+${r.score})` : ""}`);

/**
 * Owner-only: assign a thread to one or more projects. Sharing is a separate, explicit choice:
 * unshared, the link only helps the owner; shared, project members can read the thread.
 */
export function AssignForm({ threadId, preselect = [], onDone }: { threadId: string; preselect?: string[]; onDone: (message: string) => void }) {
  const { projects, error: loadError } = useProjectOptions();
  const [picked, setPicked] = useState<string[]>(preselect);
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!picked.length) return setError("Choose at least one project.");
    setBusy(true); setError("");
    try {
      await call(`/api/admin/intelligence/threads/${threadId}`, send("POST", { action: "assign", projectIds: picked, share }));
      onDone(share ? "Assigned and shared with the project team." : "Assigned. Only you can see it until you share it.");
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  return (
    <form className="gi-assign" onSubmit={submit}>
      <label className="gi-field">
        <span>Projects</span>
        <select multiple size={Math.min(6, Math.max(3, projects?.length ?? 3))} value={picked} onChange={(e) => setPicked([...e.target.selectedOptions].map((o) => o.value).slice(0, 10))} aria-describedby={`assign-hint-${threadId}`}>
          {projects?.map((p) => <option key={p.id} value={String(p.id)}>{p.title}{p.client_name ? ` · ${p.client_name}` : ""}</option>)}
        </select>
        <small id={`assign-hint-${threadId}`} className="ga-muted">Hold Ctrl or ⌘ to pick several (up to 10).</small>
      </label>
      <label className="gi-check">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
        <span>Share this thread with the project team<small className="ga-muted">Members of the chosen projects can then read it, and it may be analysed for suggestions if you allow AI processing.</small></span>
      </label>
      <ErrorNote message={error || loadError} />
      <div className="ga-actions"><button className="ga-btn ga-btn-primary" disabled={busy || !projects}><FolderPlus size={15} />{busy ? "Assigning…" : "Assign"}</button></div>
    </form>
  );
}

/** Owner-only: stop this thread (or everything from its sender/domain) from being suggested again. */
export function IgnoreForm({ threadId, onDone }: { threadId: string; onDone: (message: string) => void }) {
  const [rule, setRule] = useState<"thread" | "sender" | "domain">("thread");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    setBusy(true); setError("");
    try { await call(`/api/admin/intelligence/threads/${threadId}`, send("POST", { action: "ignore", rule })); onDone("Ignored. It will not be suggested for projects again."); }
    catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  return (
    <div className="gi-inline">
      <label className="gi-field gi-field-inline"><span>Ignore</span>
        <select value={rule} onChange={(e) => setRule(e.target.value as typeof rule)}>
          <option value="thread">This thread only</option>
          <option value="sender">Everything from this sender</option>
          <option value="domain">Everything from this sender&apos;s domain</option>
        </select>
      </label>
      <button type="button" className="ga-btn ga-btn-ghost" onClick={go} disabled={busy}><EyeOff size={15} />{busy ? "Ignoring…" : "Ignore"}</button>
      <ErrorNote message={error} />
    </div>
  );
}

/**
 * Side drawer with one email thread. Bodies are shown as plain text only (no HTML, no auto-linked URLs,
 * no remote images); attachments are download links served by the API. The mailbox owner can correct
 * the project association; a project editor can remove it from their project.
 */
export function ThreadDrawer({ threadId, onClose, onChanged, projectId, canEdit = false }: { threadId: string | null; onClose: () => void; onChanged?: () => void; projectId?: string; canEdit?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { data, error, loading, reload } = useApi<ThreadDetail>(threadId ? `/api/admin/intelligence/threads/${threadId}` : null);
  const [note, setNote] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (threadId && !d.open) d.showModal();
    if (!threadId && d.open) d.close();
  }, [threadId]);

  const done = (message: string) => { setNote(message); setActionError(""); reload(); onChanged?.(); };
  const unlink = async (pid: string, title: string) => {
    if (!window.confirm(`Remove this thread from ${title}? Project members will no longer see it, and its pending suggestions are withdrawn.`)) return;
    try { await call(`/api/admin/intelligence/threads/${threadId}`, send("POST", { action: "unlink", projectId: pid })); done("Removed from the project."); }
    catch (err) { setActionError((err as Error).message); }
  };

  const t = data && data.thread.id === threadId ? data : null;
  return (
    <dialog ref={ref} className="gi-drawer" aria-label={t ? `Email thread: ${t.thread.subject || "(no subject)"}` : "Email thread"} onClose={() => { setNote(""); setActionError(""); onClose(); }} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="gi-drawer-inner">
        <header className="gi-drawer-head">
          <div>
            <span className="ga-label">Email thread</span>
            <h2>{t ? t.thread.subject || "(no subject)" : "Loading…"}</h2>
            {t && <p className="ga-muted ga-small">{t.messages.length} {t.messages.length === 1 ? "message" : "messages"} · last {ago(t.thread.last_message_at)}{t.owner ? " · from your mailbox" : ""}</p>}
          </div>
          <button type="button" className="ga-icon-btn" aria-label="Close thread" onClick={() => ref.current?.close()}><X size={18} /></button>
        </header>
        <ErrorNote message={error} />
        {loading && !t && <Rows count={3} tall />}
        {t && <>
          <OkNote message={note} />
          <ErrorNote message={actionError} />
          <section className="gi-drawer-section" aria-label="Projects">
            <h3>Projects</h3>
            {t.links.length ? (
              <ul className="gi-links">
                {t.links.map((l) => (
                  <li key={l.project_id}>
                    <span className="gi-link-main">
                      <Link href={`/admin/projects/${l.project_id}?tab=communications`}>{l.project_title}</Link>
                      <span className="gi-tags"><Tag tone={toneOf(l.status)}>{label(l.status)}</Tag><Tag>{l.score}/100</Tag>{l.shared ? <Tag tone="green">shared</Tag> : <Tag>private to owner</Tag>}{l.source && <Tag>{label(l.source)}</Tag>}</span>
                      {!!l.reasons?.length && <small className="ga-muted">{l.reasons.map(reasonText).join(" · ")}</small>}
                    </span>
                    {l.status !== "REJECTED" && (t.owner || (canEdit && l.project_id === projectId)) && (
                      <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" onClick={() => unlink(l.project_id, l.project_title)}><Unlink size={13} />{t.owner ? "Unlink" : "Remove from project"}</button>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="gx-empty-line">Not linked to any project.</p>}
            {t.owner && (
              <details className="gi-disclose">
                <summary>Correct the project association</summary>
                <AssignForm threadId={t.thread.id} preselect={t.links.filter((l) => l.status === "SUGGESTED").map((l) => l.project_id)} onDone={done} />
                <IgnoreForm threadId={t.thread.id} onDone={done} />
              </details>
            )}
          </section>
          <section className="gi-drawer-section" aria-label="Messages">
            <h3>Messages</h3>
            <ol className="gi-messages">
              {t.messages.map((m) => (
                <li key={m.id} className={`gi-message gi-dir-${m.direction.toLowerCase()}`}>
                  <header>
                    <span className="gi-dir" aria-hidden="true">{m.direction === "OUTBOUND" ? <ArrowUpRight size={14} /> : m.direction === "INBOUND" ? <ArrowDownLeft size={14} /> : <Mail size={14} />}</span>
                    <span className="gi-from"><strong>{m.from_name || m.from_address}</strong>{m.from_name && <small className="ga-muted">{m.from_address}</small>}</span>
                    <time className="ga-small ga-muted" dateTime={m.sent_at ?? undefined}>{when(m.sent_at)}</time>
                  </header>
                  <p className="gi-to ga-small ga-muted">
                    <span className="gi-sr">{label(m.direction)} · </span>To {m.to_addresses.join(", ") || "—"}{m.cc_addresses.length ? ` · Cc ${m.cc_addresses.join(", ")}` : ""}
                  </p>
                  {/* plain text only: React escapes it, nothing is parsed as HTML or turned into links */}
                  <pre className="gi-body">{m.body_text || "(no text content)"}</pre>
                  {m.attachments.length > 0 && (
                    <ul className="gi-attach" aria-label="Attachments">
                      {m.attachments.map((a) => (
                        <li key={a.id}><a href={`/api/admin/intelligence/attachments/${a.id}`} download={a.filename} rel="noopener"><Paperclip size={13} aria-hidden="true" />{a.filename}<small className="ga-muted">{bytes(Number(a.size) || 0)}</small></a></li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
            {!t.messages.length && <p className="gx-empty-line">No messages from this thread are stored.</p>}
          </section>
        </>}
      </div>
    </dialog>
  );
}
