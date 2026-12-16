"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCheck, ChevronDown, ChevronLeft, ChevronRight, Download, Globe, Inbox, Mail, RefreshCw, Search, Send, Sparkles, Undo2 } from "lucide-react";
import type { MessageKind } from "@/lib/messages";
import type { Box, InboxMessage } from "@/lib/message-inbox";
import { formatStamp } from "@/lib/format";
import { CountUp, rise } from "@/components/admin/motion";
import { ReplyComposer } from "@/components/admin/reply-composer";
import { AddToProject } from "@/components/admin/add-to-project";
import { EmailInbox } from "@/components/admin/email-inbox";
import { setUrlParams } from "@/components/admin/url-state";

type Result = { messages: InboxMessage[]; total: number; page: number; pageSize: number; byKind: Record<MessageKind, number>; box: Box; boxes: Record<Box, number> };

const KIND_LABEL: Record<MessageKind, string> = { venture: "Venture Program", advisory: "Advisory", contact: "Contact" };
const TABS: (MessageKind | "all")[] = ["all", "venture", "advisory", "contact"];
const PAGE_SIZE = 25;

const fmtDate = (iso: string) => formatStamp(iso);
const DEFAULT_SUBJECT = "Re: your message to Gameplan";
const newToken = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");

type Source = "site" | "email";

/**
 * Messages: a switch between the form messages from the site and the member's own Gmail (Messages → Email).
 * ?view=email opens the email side; notifications about new mail link there.
 */
export function MessagesPanel({ initial }: { initial?: Result }) {
  const source: Source = useSearchParams().get("view") === "email" ? "email" : "site";
  const pick = (s: Source) => { if (s !== source) setUrlParams({ view: s === "email" ? "email" : null, thread: null }, "push"); };
  const toggle = (
    <div className="ge-source gx-rise" role="tablist" aria-label="Message source">
      <button type="button" role="tab" aria-selected={source === "site"} className={source === "site" ? "is-on" : ""} onClick={() => pick("site")}><Globe size={15} aria-hidden="true" />Website messages</button>
      <button type="button" role="tab" aria-selected={source === "email"} className={source === "email" ? "is-on" : ""} onClick={() => pick("email")}><Mail size={15} aria-hidden="true" />Email</button>
    </div>
  );
  return source === "email" ? <EmailInbox toggle={toggle} /> : <SiteMessages initial={initial} toggle={toggle} />;
}

/**
 * All form messages from the site: Inbox (not dealt with yet) and Replied (a reply was sent from GamePlan, or an
 * admin moved it by hand). Filter by form, search, page through, expand to read, reply.
 */
function SiteMessages({ initial, toggle }: { initial?: Result; toggle: ReactNode }) {
  const router = useRouter();
  const [box, setBox] = useState<Box>("inbox");
  const [moveNote, setMoveNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [kind, setKind] = useState<MessageKind | "all">("all");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Result | null>(initial ?? null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!initial);
  const [open, setOpen] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [composing, setComposing] = useState<number | null>(null);
  const [gmailNote, setGmailNote] = useState<{ ok: boolean; text: string } | null>(null);

  // back from Google after allowing sending (?connected=1&send=1|0): say how it went once, then tidy the URL
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!q.has("connected") && !q.has("error")) return;
    if (q.get("view") === "email") return;
    const granted = q.get("send") === "1";
    queueMicrotask(() => setGmailNote(q.get("connected") === "1"
      ? granted ? { ok: true, text: "Sending from Gmail is allowed. Open a message and choose Reply by email." } : { ok: false, text: "Gmail is connected, but sending wasn't allowed. Tick the send permission on Google's screen to reply from here." }
      : { ok: false, text: "Gmail wasn't connected. You can try again from a message, or from Email settings." }));
    setUrlParams({ connected: null, send: null, error: null });
  }, []);
  // the server rendered page 1 of the inbox; skip fetching that same view again on mount
  const loadedKey = useRef(initial ? "inbox|all||1|0" : "");

  // search as you type, without a request per keystroke
  useEffect(() => {
    const id = window.setTimeout(() => { setSearch(query); setPage(1); }, 300);
    return () => window.clearTimeout(id);
  }, [query]);

  useEffect(() => {
    const key = `${box}|${kind}|${search.trim()}|${page}|${reloadKey}`;
    if (loadedKey.current === key) return;
    loadedKey.current = key;
    const ctrl = new AbortController();
    const params = new URLSearchParams({ box, page: String(page), pageSize: String(PAGE_SIZE) });
    if (kind !== "all") params.set("kind", kind);
    if (search.trim()) params.set("q", search.trim());
    fetch(`/api/messages?${params}`, { signal: ctrl.signal, cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) { router.replace("/admin/login"); return; }
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`);
        setData(await res.json());
        setError("");
      })
      .catch((err) => { if (err.name !== "AbortError") setError(err.message || "Could not load messages."); })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [box, kind, search, page, reloadKey, router]);

  // Claude (Anthropic API): draft a first reply for one message
  const [drafts, setDrafts] = useState<Record<number, { busy?: boolean; text?: string; error?: string }>>({});
  const draftFor = async (id: number) => {
    setDrafts((d) => ({ ...d, [id]: { ...d[id], busy: true, error: undefined } }));
    try {
      const res = await fetch(`/api/messages/${id}/draft`, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
      setDrafts((d) => ({ ...d, [id]: { text: body.draft } }));
    } catch (err) {
      setDrafts((d) => ({ ...d, [id]: { ...d[id], busy: false, error: err instanceof Error ? err.message : "Could not draft a reply." } }));
    }
  };

  // Object Storage: export the current form's messages as a CSV in the bucket, download via a presigned link
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<{ ok: boolean; text: string } | null>(null);
  const exportCsv = async () => {
    setExporting(true);
    setExportNote(null);
    try {
      const res = await fetch(`/api/messages/export${kind === "all" ? "" : `?kind=${kind}`}`, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
      window.location.assign(body.url);
      setExportNote({ ok: true, text: `Exported ${body.count} messages. The download link works for ${Math.round(body.expiresIn / 60)} minutes.` });
    } catch (err) {
      setExportNote({ ok: false, text: err instanceof Error ? err.message : "Export failed." });
    } finally {
      setExporting(false);
    }
  };

  const refresh = useCallback(() => { setLoading(true); setReloadKey((k) => k + 1); }, []);
  const pickKind = (k: MessageKind | "all") => { setLoading(true); setKind(k); setPage(1); setOpen(null); };
  const goPage = (p: number) => { setLoading(true); setPage(p); setOpen(null); };
  const pickBox = (b: Box) => { if (b === box) return; setLoading(true); setBox(b); setPage(1); setOpen(null); setComposing(null); setMoveNote(null); };

  // move a message between Inbox and Replied by hand
  const [moving, setMoving] = useState<number | null>(null);
  const moveTo = async (id: number, to: Box) => {
    setMoving(id); setMoveNote(null);
    try {
      const res = await fetch(`/api/messages/${id}/status`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ box: to }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
      setMoveNote({ ok: true, text: to === "replied" ? "Moved to Replied." : "Moved back to the Inbox." });
      setOpen(null); refresh();
    } catch (err) { setMoveNote({ ok: false, text: err instanceof Error ? err.message : "Could not move the message." }); }
    finally { setMoving(null); }
  };

  // "Send email" under a finished AI draft: sends the (edited) draft with the original quoted, from your Gmail
  const [sending, setSending] = useState<Record<number, { busy?: boolean; error?: string; token: string }>>({});
  const sendDraft = async (m: InboxMessage) => {
    const token = sending[m.id]?.token ?? newToken();
    setSending((s) => ({ ...s, [m.id]: { busy: true, token } }));
    try {
      const ctxRes = await fetch(`/api/messages/${m.id}/reply`, { cache: "no-store" });
      const ctx = await ctxRes.json().catch(() => null);
      if (!ctxRes.ok) throw new Error(ctx?.error ?? `HTTP ${ctxRes.status}`);
      // can't send from GamePlan yet (not connected / no send permission): the composer explains and offers the fix
      if (!ctx.canSend) { setSending((s) => ({ ...s, [m.id]: { token } })); setComposing(m.id); return; }
      const res = await fetch(`/api/messages/${m.id}/reply`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: ctx.subject || DEFAULT_SUBJECT, body: drafts[m.id]?.text ?? "", includeQuote: true, clientToken: token }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        if (body?.reason) { setSending((s) => ({ ...s, [m.id]: { token } })); setComposing(m.id); return; }
        throw new Error(body?.error ?? `HTTP ${res.status}`);
      }
      setSending((s) => { const next = { ...s }; delete next[m.id]; return next; });
      setDrafts((d) => { const next = { ...d }; delete next[m.id]; return next; });
      setMoveNote({ ok: true, text: `Sent to ${m.email} from your Gmail and moved to Replied.` });
      setOpen(null); refresh();
    } catch (err) {
      setSending((s) => ({ ...s, [m.id]: { token, error: err instanceof Error ? err.message : "Could not send." } }));
    }
  };

  const allCount = data ? Object.values(data.byKind).reduce((a, b) => a + b, 0) : 0;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
      <section className="ga-pad gx-page">
        <div className="ga-head gx-rise">
          <div>
            <h1>Messages</h1>
          </div>
          <div className="ga-head-actions">
            <button type="button" className="ga-btn ga-btn-ghost" onClick={exportCsv} disabled={exporting}>
              <Download size={15} />{exporting ? "Exporting…" : kind === "all" ? "Export CSV" : `Export ${KIND_LABEL[kind]} CSV`}
            </button>
            <button type="button" className="ga-btn ga-btn-ghost" onClick={refresh} aria-label="Refresh"><RefreshCw size={15} className={loading ? "ga-spin" : ""} />Refresh</button>
          </div>
        </div>
        {toggle}
        {exportNote && <p className={exportNote.ok ? "ga-note" : "ga-error"} role="status">{exportNote.text}</p>}
        {gmailNote && <p className={gmailNote.ok ? "ga-note" : "ga-error"} role="status">{gmailNote.text}</p>}
        {moveNote && <p className={moveNote.ok ? "ga-note" : "ga-error"} role="status">{moveNote.text}</p>}

        <div className="ga-tabs ga-box-tabs gx-rise" role="tablist" aria-label="Inbox or replied">
          <button type="button" role="tab" aria-selected={box === "inbox"} className={`ga-tab ${box === "inbox" ? "is-on" : ""}`} onClick={() => pickBox("inbox")}>
            <Inbox size={15} aria-hidden="true" />Inbox<span className="ga-count">{data ? data.boxes.inbox : "–"}</span>
          </button>
          <button type="button" role="tab" aria-selected={box === "replied"} className={`ga-tab ${box === "replied" ? "is-on" : ""}`} onClick={() => pickBox("replied")}>
            <CheckCheck size={15} aria-hidden="true" />Replied<span className="ga-count">{data ? data.boxes.replied : "–"}</span>
          </button>
        </div>

        <div className="gx-kpis gx-kpis-4">
          {TABS.map((t, i) => (
            <button key={t} type="button" className={`gx-kpi gx-glass gx-rise gx-kpi-btn gx-kind-tile-${t} ${kind === t ? "is-on" : ""}`} style={rise(i)} onClick={() => pickKind(t)} aria-pressed={kind === t}>
              <span className="gx-kpi-label">{t === "all" ? "All forms" : KIND_LABEL[t]}</span>
              <strong className="gx-kpi-value"><CountUp value={data ? (t === "all" ? allCount : data.byKind[t]) : 0} /></strong>
              <small>{box === "replied" ? "replied" : t === "all" ? "waiting for a reply" : "in the inbox"}</small>
            </button>
          ))}
        </div>

        <div className="ga-toolbar gx-toolbar gx-glass gx-rise" style={rise(4)}>
          <div className="ga-tabs" role="tablist" aria-label="Form">
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" aria-selected={kind === t} className={`ga-tab ${kind === t ? "is-on" : ""}`} onClick={() => pickKind(t)}>
                {t === "all" ? "All forms" : KIND_LABEL[t]}
                <span className="ga-count">{data ? (t === "all" ? allCount : data.byKind[t]) : "–"}</span>
              </button>
            ))}
          </div>
          <label className="ga-search">
            <Search size={15} aria-hidden="true" />
            <input type="search" value={query} onChange={(e) => { setLoading(true); setQuery(e.target.value); }} placeholder="Search name, email, company or message" aria-label="Search messages" />
          </label>
        </div>

        {error && <p className="ga-error" role="alert">{error}</p>}

        <div className="ga-list" aria-busy={loading} key={data?.messages.map((m) => m.id).join(",")}>
          {data && data.messages.length === 0 && !loading && (
            <p className="ga-empty">{search || kind !== "all" ? "No messages match." : box === "replied" ? "Nothing here yet. Messages move here when you send a reply, or with Move to Replied." : "Inbox zero. New form messages appear here."}</p>
          )}
          {data?.messages.map((m, i) => {
            const isOpen = open === m.id;
            return (
              <article key={m.id} className={`ga-msg gx-rise ${isOpen ? "is-open" : ""}`} style={rise(i)}>
                <button type="button" className="ga-msg-row" onClick={() => setOpen(isOpen ? null : m.id)} aria-expanded={isOpen}>
                  <span className={`ga-kind ga-kind-${m.kind}`}>{KIND_LABEL[m.kind]}</span>
                  <span className="ga-msg-who">
                    <strong>{m.name}</strong>
                    <span className="ga-muted">{m.company ? `${m.company} · ` : ""}{m.email}</span>
                  </span>
                  <span className="ga-msg-preview ga-muted">{m.notes || Object.values(m.answers).join(" · ") || m.message.split("\n").find((l) => l.trim() && !l.endsWith(","))}</span>
                  <span className="ga-msg-date ga-muted">{fmtDate(m.createdAt)}{m.locale === "ar" && <span className="ga-lang">AR</span>}{m.replied && <span className="ga-lang ga-replied-tag">Replied</span>}</span>
                  <ChevronDown size={16} className="ga-chev" aria-hidden="true" />
                </button>
                {isOpen && (
                  <div className="ga-msg-body">
                    <dl className="ga-facts">
                      <div><dt>Email</dt><dd><a href={`mailto:${m.email}`}>{m.email}</a></dd></div>
                      {m.phone && <div><dt>Phone</dt><dd><a href={`tel:${m.phone}`}>{m.phone}</a></dd></div>}
                      {m.company && <div><dt>Company</dt><dd>{m.company}</dd></div>}
                      {Object.entries(m.answers).map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}
                      {m.notes && <div><dt>Notes</dt><dd>{m.notes}</dd></div>}
                      <div><dt>Sent from</dt><dd>{m.page ? <a href={m.page} target="_blank" rel="noreferrer">{m.page.replace(/^https?:\/\//, "")}</a> : "—"}</dd></div>
                      {m.replied && <div><dt>Replied</dt><dd>{m.replied.how === "SENT" ? "Reply sent from GamePlan" : "Marked as replied"}{m.replied.by ? ` by ${m.replied.by}` : ""} · {fmtDate(m.replied.at)}</dd></div>}
                    </dl>
                    <div className="ga-letter">
                      <span className="ga-label">Full message</span>
                      <pre dir={m.locale === "ar" ? "rtl" : "ltr"}>{m.message}</pre>
                      <div className="ga-actions">
                        <button type="button" className="ga-btn ga-btn-primary" onClick={() => setComposing(composing === m.id ? null : m.id)} aria-expanded={composing === m.id}>
                          <Mail size={15} />{drafts[m.id]?.text ? "Reply with this draft" : "Reply by email"}
                        </button>
                        <button type="button" className="ga-btn ga-btn-ghost" onClick={() => draftFor(m.id)} disabled={drafts[m.id]?.busy}>
                          <Sparkles size={15} />{drafts[m.id]?.busy ? "Drafting…" : drafts[m.id]?.text ? "Redraft" : "Draft a reply with AI"}
                        </button>
                        {m.replied
                          ? <button type="button" className="ga-btn ga-btn-ghost" onClick={() => moveTo(m.id, "inbox")} disabled={moving === m.id}><Undo2 size={15} />{moving === m.id ? "Moving…" : "Move back to Inbox"}</button>
                          : <button type="button" className="ga-btn ga-btn-ghost" onClick={() => moveTo(m.id, "replied")} disabled={moving === m.id}><CheckCheck size={15} />{moving === m.id ? "Moving…" : "Move to Replied"}</button>}
                      </div>
                      <AddToProject messageId={m.id} projects={m.projects ?? []} onDone={refresh} />
                      {composing === m.id && (
                        <ReplyComposer key={m.id} messageId={m.id} rtl={m.locale === "ar"} draft={drafts[m.id]?.text} onClose={() => setComposing(null)} onSent={refresh}
                          mailto={`mailto:${m.email}?subject=${encodeURIComponent("Re: your message to Gameplan")}${drafts[m.id]?.text ? `&body=${encodeURIComponent(drafts[m.id].text!)}` : ""}`} />
                      )}
                      {drafts[m.id]?.error && <p className="ga-error" role="alert">{drafts[m.id].error}</p>}
                      {drafts[m.id]?.text !== undefined && (
                        <label className="ga-draft">
                          <span className="ga-label">AI draft · edit before sending</span>
                          <textarea dir={m.locale === "ar" ? "rtl" : "ltr"} rows={8} value={drafts[m.id].text}
                            onChange={(e) => setDrafts((d) => ({ ...d, [m.id]: { ...d[m.id], text: e.target.value } }))} />
                        </label>
                      )}
                      {drafts[m.id]?.text?.trim() && !drafts[m.id]?.busy && composing !== m.id && (
                        <div className="ga-draft-send">
                          <div className="ga-actions">
                            <button type="button" className="ga-btn ga-btn-primary" onClick={() => sendDraft(m)} disabled={sending[m.id]?.busy}>
                              <Send size={15} />{sending[m.id]?.busy ? "Sending…" : "Send email"}
                            </button>
                          </div>
                          <small className="ga-muted">Sends this draft to {m.email} from your Gmail, with their message quoted below it.</small>
                          {sending[m.id]?.error && <p className="ga-error" role="alert">{sending[m.id].error}</p>}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {data && data.total > data.pageSize && (
          <nav className="ga-pager" aria-label="Pages">
            <button type="button" className="ga-btn ga-btn-ghost" disabled={page <= 1} onClick={() => goPage(page - 1)}><ChevronLeft size={15} />Newer</button>
            <span className="ga-muted">Page {data.page} of {pages} · {data.total} messages</span>
            <button type="button" className="ga-btn ga-btn-ghost" disabled={page >= pages} onClick={() => goPage(page + 1)}>Older<ChevronRight size={15} /></button>
          </nav>
        )}
      </section>
  );
}
