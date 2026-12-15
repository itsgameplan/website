"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Ban, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, FolderInput, Inbox, Link2, ListPlus, Mail, MailCheck, RefreshCw, Search, Send, ShieldCheck, Sparkles, Undo2 } from "lucide-react";
import { ApiError, ErrorNote, OkNote, Tag, ago, call, send, toneOf, useApi, when } from "@/components/admin/intelligence/shared";
import { rise } from "@/components/admin/motion";
import { setUrlParams } from "@/components/admin/url-state";

/* Shapes returned by /api/admin/intelligence/email (lib/intelligence/email-inbox.ts). */
type View = "inbox" | "all" | "done";
type LinkRef = { projectId: string; projectTitle: string; status: string; shared: boolean };
type ThreadRow = {
  id: string; subject: string; messageCount: number; lastMessageAt: string | null; lastDirection: string | null; from: string | null; fromName: string | null;
  snippet: string | null; waiting: boolean; handled: boolean; links: LinkRef[];
  brief: { summary: string; needsReply: boolean; urgency: string; actionCount: number; fresh: boolean } | null;
};
type AiState = "on" | "needs_permission" | "off";
type InboxData =
  | { connected: false; gmailAvailable: boolean; aiMode: string; sendAvailable: boolean }
  | {
    connected: true; gmailAvailable: boolean; aiMode: string; sendAvailable: boolean;
    connection: { email: string | null; status: string; needsReconnect: boolean; lastSyncAt: string | null };
    ai: AiState; sendGranted: boolean; view: View; page: number; pageSize: number; total: number;
    counts: Record<View, number>; domains: { domain: string; count: number; approved: boolean }[]; approvedDomains: string[];
    projects: { id: string; title: string }[]; threads: ThreadRow[];
  };
type Action = { type: "REPLY" | "ASSIGN_PROJECT" | "CREATE_TASK" | "IGNORE_SENDER" | "MARK_DONE"; label: string; detail: string; projectId: string | null; projectTitle: string | null; taskTitle: string | null };
type Brief = { summary: string; needsReply: boolean; urgency: string; provider: string; at: string | null; fresh: boolean; actions: Action[] };
type ThreadData = {
  thread: { id: string; subject: string; participants: string[]; lastMessageAt: string | null; handled: boolean; ignored: boolean };
  messages: { id: string; direction: string; from: string; fromName: string; to: string[]; sentAt: string | null; text: string }[];
  links: LinkRef[]; brief: Brief | null; ai: AiState;
  reply: { canSend: boolean; reason: string | null; to: string | null; toName: string | null; from: string | null; subject: string };
};

const VIEWS: { key: View; label: string; icon: ReactNode }[] = [
  { key: "inbox", label: "Needs reply", icon: <Inbox size={15} aria-hidden="true" /> },
  { key: "all", label: "All email", icon: <Mail size={15} aria-hidden="true" /> },
  { key: "done", label: "Handled", icon: <CheckCheck size={15} aria-hidden="true" /> },
];
const BLOCK_TEXT: Record<string, string> = {
  disabled: "Sending from GamePlan is turned off for this workspace. You can still reply from Gmail.",
  not_connected: "Connect your Gmail to send replies from GamePlan.",
  needs_reconnect: "Your Gmail connection needs to be renewed before you can send from GamePlan.",
  needs_send_permission: "Allow GamePlan to send from your Gmail. It only ever sends a reply when you press Send.",
  no_recipient: "There is no one to reply to in this thread yet.",
};
const newToken = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");
const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

async function connectGmail(sendScope: boolean) {
  const { url } = await call<{ url: string }>("/api/admin/intelligence/gmail/connect", send("POST", { send: sendScope, returnTo: "/admin" }));
  window.location.assign(url);
}

/**
 * Messages → Email: the signed-in member's own synced Gmail. Filter it, read a one-sentence AI summary of a
 * thread with the recommended next action, and reply in place (write it, or let AI draft it, then edit or send).
 */
export function EmailInbox({ toggle }: { toggle: ReactNode }) {
  const [view, setView] = useState<View>("inbox");
  const [domain, setDomain] = useState("");
  const [approvedOnly, setApprovedOnly] = useState(false);
  const [project, setProject] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState("");

  // a notification links to ?view=email&thread=<id>: open that thread (in All email, so it shows whatever its state)
  const linked = useSearchParams().get("thread");
  const [seen, setSeen] = useState<string | null>(null);
  if (linked !== seen) {
    setSeen(linked);
    if (linked && /^[1-9]\d{0,18}$/.test(linked)) { setView("all"); setPage(1); setOpen(linked); }
  }
  // closed, or another thread opened: the link is used up, so following the same notification again opens it again
  useEffect(() => { if (linked && linked === seen && open !== linked) setUrlParams({ thread: null }); }, [linked, seen, open]);

  useEffect(() => {
    const id = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(id);
  }, [query]);

  const params = new URLSearchParams({ view, page: String(page) });
  if (domain) params.set("domain", domain);
  if (approvedOnly) params.set("approved", "1");
  if (project) params.set("project", project);
  if (search) params.set("q", search);
  const { data, error, loading, off, reload } = useApi<InboxData>(`/api/admin/intelligence/email?${params}`);

  const pick = (fn: () => void) => { fn(); setPage(1); setOpen(null); };
  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key); setNote(null);
    try { const text = await fn(); if (text) setNote({ ok: true, text }); }
    catch (e) { setNote({ ok: false, text: message(e, "That didn't work.") }); }
    finally { setBusy(""); }
  };
  const syncNow = () => run("sync", async () => {
    await call("/api/admin/intelligence/gmail/sync", send("POST", { mode: "incremental" }));
    window.setTimeout(reload, 4000);
    return "Checking Gmail for new mail. The list refreshes in a moment.";
  });
  const allowAi = () => run("ai", async () => {
    await call("/api/admin/intelligence/gmail", send("PATCH", { allowAiProcessing: true }));
    reload();
    return "AI summaries are on for your email. Open a thread to get its summary and recommended action.";
  });

  const head = (
    <div className="ga-head gx-rise">
      <div><h1>Messages</h1></div>
      <div className="ga-head-actions">
        {data?.connected && <button type="button" className="ga-btn ga-btn-ghost" onClick={syncNow} disabled={busy === "sync" || data.connection.needsReconnect}><MailCheck size={15} />{busy === "sync" ? "Checking…" : "Check Gmail"}</button>}
        <button type="button" className="ga-btn ga-btn-ghost" onClick={reload} aria-label="Refresh"><RefreshCw size={15} className={loading ? "ga-spin" : ""} />Refresh</button>
      </div>
    </div>
  );

  if (off || (data && !data.connected)) {
    return (
      <section className="ga-pad gx-page">
        {head}{toggle}
        <div className="ga-empty gx-rise" role="status">
          <Mail size={26} aria-hidden="true" />
          <p><strong>{off || !data?.gmailAvailable ? "Email is not enabled for this workspace" : "Connect your Gmail to see your email here"}</strong></p>
          <p className="ga-small">{off || !data?.gmailAvailable
            ? "An administrator can turn on the Gmail integration. Nothing is read until then."
            : "Only mail that matches your own sync rules is brought in, and only you can see it unless you file a thread under a project."}</p>
          {!off && data?.gmailAvailable && (
            <div className="ga-actions">
              <button type="button" className="ga-btn ga-btn-primary" disabled={busy === "connect"} onClick={() => run("connect", () => connectGmail(false))}><Link2 size={15} />{busy === "connect" ? "Opening Google…" : "Connect Gmail"}</button>
              <Link className="ga-btn ga-btn-ghost" href="/admin/settings/email">Email settings</Link>
            </div>
          )}
          {note && !note.ok && <ErrorNote message={note.text} />}
        </div>
      </section>
    );
  }

  const d = data?.connected ? data : null;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  const filtered = Boolean(domain || approvedOnly || project || search);

  return (
    <section className="ga-pad gx-page">
      {head}{toggle}
      {note && (note.ok ? <OkNote message={note.text} /> : <ErrorNote message={note.text} />)}
      {d?.connection.needsReconnect && <p className="ga-error" role="status">Your Gmail connection needs to be renewed. <Link href="/admin/settings/email">Reconnect in Email settings</Link>.</p>}
      {d?.ai === "needs_permission" && (
        <div className="ge-banner gx-glass gx-rise" role="status">
          <Sparkles size={16} aria-hidden="true" />
          <span><strong>Let AI summarise your email?</strong> It writes a one-sentence summary and a recommended action for each thread, and drafts a reply when you ask. Nothing is sent without your click.</span>
          <button type="button" className="ga-btn ga-btn-primary" onClick={allowAi} disabled={busy === "ai"}>{busy === "ai" ? "Turning on…" : "Allow AI summaries"}</button>
        </div>
      )}

      <div className="ga-tabs ga-box-tabs gx-rise" role="tablist" aria-label="Email view">
        {VIEWS.map((v) => (
          <button key={v.key} type="button" role="tab" aria-selected={view === v.key} className={`ga-tab ${view === v.key ? "is-on" : ""}`} onClick={() => pick(() => setView(v.key))}>
            {v.icon}{v.label}<span className="ga-count">{d ? d.counts[v.key] : "–"}</span>
          </button>
        ))}
      </div>

      <div className="ga-toolbar gx-toolbar gx-glass gx-rise ge-filters" style={rise(1)}>
        <label className="ge-filter">
          <span className="ga-label">Domain</span>
          <select value={domain} onChange={(e) => pick(() => setDomain(e.target.value))} aria-label="Filter by domain">
            <option value="">All domains</option>
            {d?.domains.map((x) => <option key={x.domain} value={x.domain}>{x.domain} ({x.count}){x.approved ? " ✓" : ""}</option>)}
            {domain && !d?.domains.some((x) => x.domain === domain) && <option value={domain}>{domain}</option>}
          </select>
        </label>
        <label className="ge-filter">
          <span className="ga-label">Project</span>
          <select value={project} onChange={(e) => pick(() => setProject(e.target.value))} aria-label="Filter by project">
            <option value="">Any project</option>
            <option value="none">Not filed under a project</option>
            {d?.projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </label>
        <label className="gi-check-inline ge-approved" title={d?.approvedDomains.length ? `Approved: ${d.approvedDomains.join(", ")}` : "No approved domains yet. Add them in Email settings or track a client domain on a project."}>
          <input type="checkbox" checked={approvedOnly} onChange={(e) => pick(() => setApprovedOnly(e.target.checked))} />
          <ShieldCheck size={14} aria-hidden="true" />Approved domains only
        </label>
        <label className="ga-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search subject, sender or text" aria-label="Search email" />
        </label>
      </div>

      {error && <ErrorNote message={error} />}

      <div className="ga-list" aria-busy={loading}>
        {d && d.threads.length === 0 && !loading && (
          <p className="ga-empty">{filtered ? "No email matches these filters." : view === "inbox" ? "Nothing is waiting for a reply." : view === "done" ? "Nothing handled yet. Threads move here when you reply or mark them done." : "No synced email yet. Use Check Gmail, or review your sync rules in Email settings."}</p>
        )}
        {d?.threads.map((t, i) => {
          const isOpen = open === t.id;
          return (
            <article key={t.id} className={`ga-msg gx-rise ${isOpen ? "is-open" : ""}`} style={rise(i)}>
              <button type="button" className="ga-msg-row ge-row" onClick={() => setOpen(isOpen ? null : t.id)} aria-expanded={isOpen}>
                <span className="gi-tags">
                  {t.waiting ? <Tag tone={t.brief?.urgency === "HIGH" ? "red" : "amber"}>{t.brief?.urgency === "HIGH" ? "Urgent" : "Needs reply"}</Tag> : <Tag tone="green">{t.lastDirection === "OUTBOUND" ? "You replied" : "Handled"}</Tag>}
                </span>
                <span className="ga-msg-who">
                  <strong>{t.fromName?.trim() || t.from || "Unknown sender"}</strong>
                  <span className="ga-muted">{t.subject || "(no subject)"}</span>
                </span>
                <span className="ga-msg-preview ga-muted">{t.brief ? <><Sparkles size={12} aria-hidden="true" className="ge-spark" /> {t.brief.summary}</> : t.snippet}</span>
                <span className="ga-msg-date ga-muted">
                  {t.links.filter((l) => l.status === "CONFIRMED").slice(0, 1).map((l) => <span key={l.projectId} className="ga-lang">{l.projectTitle}</span>)}
                  {ago(t.lastMessageAt)}
                </span>
                <ChevronDown size={16} className="ga-chev" aria-hidden="true" />
              </button>
              {isOpen && d && <ThreadDetail id={t.id} projects={d.projects} onChanged={reload} onNote={setNote} onClose={() => setOpen(null)} />}
            </article>
          );
        })}
        {/* a thread opened from a notification that is not on this page of the list */}
        {d && open && !d.threads.some((t) => t.id === open) && (
          <article className="ga-msg is-open"><ThreadDetail id={open} projects={d.projects} onChanged={reload} onNote={setNote} onClose={() => setOpen(null)} standalone /></article>
        )}
      </div>

      {d && d.total > d.pageSize && (
        <nav className="ga-pager" aria-label="Pages">
          <button type="button" className="ga-btn ga-btn-ghost" disabled={page <= 1} onClick={() => { setPage(page - 1); setOpen(null); }}><ChevronLeft size={15} />Newer</button>
          <span className="ga-muted">Page {d.page} of {pages} · {d.total} threads</span>
          <button type="button" className="ga-btn ga-btn-ghost" disabled={page >= pages} onClick={() => { setPage(page + 1); setOpen(null); }}>Older<ChevronRight size={15} /></button>
        </nav>
      )}
      {d && <p className="ga-small ga-muted ge-foot">{d.connection.email} · last checked {ago(d.connection.lastSyncAt)} · <Link href="/admin/settings/email">Email settings</Link></p>}
    </section>
  );
}

function ThreadDetail({ id, projects, onChanged, onNote, onClose, standalone }: {
  id: string; projects: { id: string; title: string }[]; onChanged: () => void; onNote: (n: { ok: boolean; text: string } | null) => void; onClose: () => void; standalone?: boolean;
}) {
  const path = `/api/admin/intelligence/email/${id}`;
  const { data, error, loading, reload } = useApi<ThreadData>(path);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [briefing, setBriefing] = useState(false);
  const [text, setText] = useState("");
  const [drafted, setDrafted] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [offer, setOffer] = useState(""); // a draft that arrived after the member had started writing
  const replyBox = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [block, setBlock] = useState<string | null>(null);
  const [assignTo, setAssignTo] = useState("");
  const [done, setDone] = useState<string[]>([]);
  const token = useRef(newToken());
  const asked = useRef(false);

  const shown = brief ?? data?.brief ?? null;
  const recommended = shown?.actions[0] ?? null;
  const reason = block ?? (data && !data.reply.canSend ? data.reply.reason : null);

  const writeBrief = async (force: boolean) => {
    setBriefing(true); setErr("");
    try { const r = await call<{ brief: Brief }>(path, send("POST", { action: "brief", force })); setBrief(r.brief); onChanged(); }
    catch (e) { setErr(message(e, "Could not summarise this thread.")); }
    finally { setBriefing(false); }
  };
  // first time a thread is opened (or it changed since its brief): write the brief without being asked
  useEffect(() => {
    if (!data || asked.current || data.ai !== "on" || (data.brief && data.brief.fresh)) return;
    asked.current = true;
    queueMicrotask(() => void writeBrief(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // fills the reply box with an AI draft; the member edits it or sends it as it is
  const draftWithAi = async () => {
    const own = text.trim() && text !== drafted;
    if (own && !confirm("Replace what you wrote with an AI draft?")) return;
    const before = text;
    setDrafting(true); setErr(""); setOffer("");
    try {
      const r = await call<{ draft: string }>(path, send("POST", { action: "draft" }));
      // writing goes on while the AI works: newer text is kept and the draft is offered next to it
      if ((replyBox.current?.value ?? before) !== before) { setOffer(r.draft); return; }
      setText(r.draft); setDrafted(r.draft);
      requestAnimationFrame(() => { replyBox.current?.focus({ preventScroll: true }); replyBox.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); });
    } catch (e) { setErr(message(e, "Could not draft a reply.")); }
    finally { setDrafting(false); }
  };

  const act = async (key: string, body: Record<string, unknown>, ok: string, close = false) => {
    setBusy(key); setErr(""); onNote(null);
    try {
      await call(path, send("POST", body));
      setDone((x) => [...x, key]);
      onNote({ ok: true, text: ok });
      onChanged();
      if (close) onClose(); else reload();
    } catch (e) { setErr(message(e, "That didn't work.")); }
    finally { setBusy(""); }
  };
  const sendReply = async () => {
    if (!text.trim()) { setErr("Write a reply first."); return; }
    setBusy("reply"); setErr(""); onNote(null);
    try {
      const res = await fetch(path, { ...send("POST", { action: "reply", body: text, clientToken: token.current }), cache: "no-store", credentials: "same-origin" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        if (body?.reason) { setBlock(body.reason); return; }
        throw new ApiError(body?.error ?? `Request failed (${res.status}).`, res.status);
      }
      token.current = newToken();
      onNote({ ok: true, text: `Reply sent to ${body.to} from your Gmail.` });
      onChanged(); onClose();
    } catch (e) { setErr(message(e, "Could not send.")); }
    finally { setBusy(""); }
  };
  const runAction = (a: Action, key: string) => {
    if (a.type === "REPLY") return void draftWithAi();
    if (a.type === "ASSIGN_PROJECT" && a.projectId) return void act(key, { action: "assign", projectId: a.projectId }, `Filed under ${a.projectTitle}. It now shows on that project's Communications tab.`);
    if (a.type === "CREATE_TASK" && a.projectId) return void act(key, { action: "task", projectId: a.projectId, title: a.taskTitle }, `Task added to ${a.projectTitle}.`);
    if (a.type === "IGNORE_SENDER") return void act(key, { action: "ignore" }, "Sender ignored. Their mail no longer shows here.", true);
    if (a.type === "MARK_DONE") return void act(key, { action: "done" }, "Marked as handled.", true);
  };
  const ICON: Record<Action["type"], ReactNode> = { REPLY: <Sparkles size={14} />, ASSIGN_PROJECT: <FolderInput size={14} />, CREATE_TASK: <ListPlus size={14} />, IGNORE_SENDER: <Ban size={14} />, MARK_DONE: <CheckCheck size={14} /> };

  if (!data) return <div className="ga-msg-body ge-body"><p className="ga-muted ga-small">{error || (loading ? "Loading…" : "")}</p></div>;
  const confirmed = data.links.filter((l) => l.status === "CONFIRMED");
  const free = projects.filter((p) => !confirmed.some((l) => l.projectId === p.id));

  return (
    <div className="ga-msg-body ge-body">
      <div className="ge-thread">
        {standalone && <p className="ge-subject"><strong>{data.thread.subject || "(no subject)"}</strong></p>}
        {data.messages.map((m) => (
          <div key={m.id} className={`ge-mail ${m.direction === "OUTBOUND" ? "is-out" : ""}`}>
            <p className="ge-mail-head"><strong>{m.direction === "OUTBOUND" ? "You" : m.fromName?.trim() || m.from}</strong><span className="ga-muted">{m.direction === "OUTBOUND" ? `to ${m.to.slice(0, 2).join(", ")}` : m.from} · {when(m.sentAt)}</span></p>
            <pre dir="auto">{m.text.trim() || "(no text)"}</pre>
          </div>
        ))}
        {data.messages.length === 0 && <p className="ga-muted ga-small">No readable messages in this thread.</p>}
      </div>

      <div className="ge-side">
        <div className="gi-summary">
          <p className="gi-ai-label"><Sparkles size={13} aria-hidden="true" />AI summary{shown && <span className="gi-tags"><Tag tone={toneOf(shown.urgency)}>{shown.urgency.toLowerCase()}</Tag>{shown.provider === "mock" && <Tag title="Test provider: not a real model">mock</Tag>}</span>}</p>
          {shown ? <p className="gi-summary-text">{shown.summary}</p>
            : briefing ? <p className="ga-muted ga-small">Reading the thread…</p>
            : data.ai === "on" ? <p className="ga-muted ga-small">No summary yet.</p>
            : <p className="ga-muted ga-small">{data.ai === "needs_permission" ? "Allow AI summaries (banner above) to get a summary, a recommended action and reply drafts." : "AI summaries of email are turned off for this workspace."}</p>}
          {recommended && (
            <div className="ge-next">
              <span className="ga-label">Recommended action</span>
              <button type="button" className="ga-btn ga-btn-ghost ge-action" disabled={Boolean(busy) || drafting || briefing || done.includes("recommended") || (recommended.type === "REPLY" && data.ai !== "on")}
                onClick={() => runAction(recommended, "recommended")}>
                {done.includes("recommended") ? <CheckCheck size={14} /> : ICON[recommended.type]}{busy === "recommended" ? "Working…" : recommended.label}
              </button>
              {recommended.detail && <small className="ga-muted">{recommended.detail}</small>}
            </div>
          )}
          {data.ai === "on" && <button type="button" className="ge-link" onClick={() => writeBrief(true)} disabled={briefing}><RefreshCw size={12} className={briefing ? "ga-spin" : ""} />{briefing ? "Summarising…" : shown ? "Summarise again" : "Summarise"}</button>}
        </div>

        <section className="ge-reply" aria-label="Reply">
        <div className="ge-reply-head">
          <span className="ga-label">Reply{data.reply.to ? ` to ${data.reply.to}` : ""}</span>
          {data.ai === "on" && data.reply.to && (
            <button type="button" className="ga-btn ga-btn-ghost ge-action" onClick={draftWithAi} disabled={drafting || busy === "reply"}>
              <Sparkles size={14} className={drafting ? "ga-spin" : ""} />{drafting ? "Drafting…" : drafted ? "Draft again" : "Draft email with AI"}
            </button>
          )}
        </div>
        <textarea ref={replyBox} dir="auto" rows={8} value={text} onChange={(e) => setText(e.target.value)} aria-busy={drafting} aria-label="Reply text"
          placeholder={data.ai === "on" ? "Write a reply, or let AI draft one…" : "Write a reply…"} />
        {offer && <div className="ga-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => { setText(offer); setDrafted(offer); setOffer(""); }}><Sparkles size={14} />Replace with the AI draft</button><button type="button" className="ga-btn ga-btn-ghost" onClick={() => setOffer("")}>Keep mine</button></div>}
        {drafted && text === drafted && !drafting && <small className="ga-muted">AI draft. Read it, edit it if you like, then send.</small>}
        {reason ? (
          <div className="ge-block">
            <p className="ga-small">{BLOCK_TEXT[reason] ?? "Replies can't be sent from GamePlan right now."}</p>
            {["not_connected", "needs_reconnect", "needs_send_permission"].includes(reason) && (
              <button type="button" className="ga-btn ga-btn-primary" disabled={busy === "connect"} onClick={async () => { setBusy("connect"); try { await connectGmail(true); } catch (e) { setErr(message(e, "Could not open Google.")); setBusy(""); } }}>
                <Link2 size={15} />{busy === "connect" ? "Opening Google…" : reason === "needs_send_permission" ? "Allow sending from Gmail" : reason === "needs_reconnect" ? "Reconnect Gmail" : "Connect Gmail"}
              </button>
            )}
          </div>
        ) : (
          <div className="ga-draft-send">
            <div className="ga-actions">
              <button type="button" className="ga-btn ga-btn-primary" onClick={sendReply} disabled={busy === "reply" || !text.trim()}><Send size={15} />{busy === "reply" ? "Sending…" : "Send reply"}</button>
            </div>
            <small className="ga-muted">Sends from {data.reply.from ?? "your Gmail"} to {data.reply.to}, in this thread.</small>
          </div>
        )}
        <ErrorNote message={err} />
        </section>

        <div className="ge-file">
          <span className="ga-label">Projects</span>
          {confirmed.length > 0 && <span className="gi-tags">{confirmed.map((l) => <Link key={l.projectId} href={`/admin/projects/${l.projectId}?tab=communications`}><Tag tone="green">{l.projectTitle}</Tag></Link>)}</span>}
          <div className="gi-mini-form">
            <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} aria-label="File under a project">
              <option value="">{confirmed.length ? "Add another project…" : "File under a project…"}</option>
              {free.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
            <button type="button" className="ga-btn ga-btn-ghost" disabled={!assignTo || Boolean(busy)}
              onClick={() => { const p = projects.find((x) => x.id === assignTo); setAssignTo(""); void act("assign", { action: "assign", projectId: assignTo }, `Filed under ${p?.title ?? "the project"}. It now shows on that project's Communications tab.`); }}>
              <FolderInput size={14} />{busy === "assign" ? "Filing…" : "File"}
            </button>
          </div>
        </div>
        <div className="ga-actions">
          {data.thread.handled
            ? <button type="button" className="ga-btn ga-btn-ghost" disabled={Boolean(busy)} onClick={() => act("undone", { action: "undone" }, "Moved back to Needs reply.", true)}><Undo2 size={15} />Move back to Needs reply</button>
            : <button type="button" className="ga-btn ga-btn-ghost" disabled={Boolean(busy)} onClick={() => act("done", { action: "done" }, "Marked as handled.", true)}><CheckCheck size={15} />Mark as handled</button>}
          <button type="button" className="ga-btn ga-btn-ghost" disabled={Boolean(busy)} onClick={() => act("ignore", { action: "ignore" }, "Sender ignored. Their mail no longer shows here.", true)}><Ban size={15} />Ignore sender</button>
        </div>
      </div>
    </div>
  );
}
