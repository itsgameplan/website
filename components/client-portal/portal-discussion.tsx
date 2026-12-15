"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import type { ClientComment, ClientCommentPage } from "@/lib/client-portal";
import type { ClientPortalCopy } from "@/i18n/client-portal";

/**
 * A client's project discussion: the newest messages first load with the page, "Load earlier messages" fetches
 * older pages (keyset cursor), and sending a message re-reads the newest page, so what is on screen only ever grows
 * (nothing already loaded is dropped), whatever the page size.
 */

const order = (a: ClientComment, b: ClientComment) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : BigInt(a.id) < BigInt(b.id) ? -1 : 1);
/** Union by id (newer copy wins), oldest first. */
function merge(current: ClientComment[], incoming: ClientComment[]) {
  const byId = new Map(current.map((c) => [c.id, c]));
  for (const c of incoming) byId.set(c.id, c);
  return [...byId.values()].sort(order);
}

type Labels = Pick<ClientPortalCopy, "you" | "team" | "edited" | "removed" | "noComments" | "write" | "send" | "sending" | "signedOut" | "loadEarlier" | "loadingEarlier" | "loadFailed" | "retry">;

export function DiscussionPanel({ projectId, locale, labels, initial }: { projectId: string; locale: string; labels: Labels; initial: ClientCommentPage }) {
  const [thread, setThread] = useState<{ items: ClientComment[]; cursor: string | null }>({ items: initial.comments, cursor: initial.hasMore ? initial.nextCursor : null });
  const { items, cursor } = thread;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  const endpoint = `/api/client/projects/${projectId}/comments`;
  const fmt = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

  // open at the newest message, and follow new ones while the reader is at the bottom
  useEffect(() => { if (stick.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [items]);

  const loadEarlier = useCallback(async () => {
    if (!cursor || loading) return;
    stick.current = false; setLoading(true); setError("");
    try {
      const res = await fetch(`${endpoint}?before=${encodeURIComponent(cursor)}`, { cache: "no-store" });
      if (res.status === 401) throw new Error(labels.signedOut);
      const data = (await res.json().catch(() => null)) as (ClientCommentPage & { error?: string }) | null;
      if (!res.ok || !data) throw new Error(data?.error || labels.loadFailed);
      setThread((t) => ({ items: merge(t.items, data.comments), cursor: data.hasMore ? data.nextCursor : null }));
    } catch (err) { setError((err as Error).message || labels.loadFailed); } finally { setLoading(false); }
  }, [cursor, loading, endpoint, labels.signedOut, labels.loadFailed]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !body.trim()) return;
    setBusy(true); setSendError("");
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) { setSendError(labels.signedOut); return; }
      if (!res.ok) throw new Error(data.error || "Could not send your message.");
      setBody("");
      // re-read the newest page; if it does not touch what is on screen (a burst of messages) start again from it
      const fresh = await fetch(endpoint, { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<ClientCommentPage>) : null)).catch(() => null);
      if (fresh) {
        stick.current = true;
        setThread((t) => t.items.some((c) => fresh.comments.some((n) => n.id === c.id))
          ? { items: merge(t.items, fresh.comments), cursor: t.cursor }
          : { items: fresh.comments, cursor: fresh.hasMore ? fresh.nextCursor : null });
      }
    } catch (err) { setSendError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <>
      {!items.length && <p className="gp-portal-empty">{labels.noComments}</p>}
      {cursor && (
        <div className="gp-portal-earlier">
          <button type="button" className="gp-portal-earlier-btn gp-mono" onClick={loadEarlier} disabled={loading}>{loading ? labels.loadingEarlier : labels.loadEarlier}</button>
          {error && <p className="gp-demo-msg" role="alert">{error} <button type="button" className="gp-portal-earlier-btn" onClick={loadEarlier}>{labels.retry}</button></p>}
        </div>
      )}
      <ol className="gp-portal-thread" ref={list} aria-live="polite" aria-busy={loading}>
        {items.map((m) => (
          <li key={m.id} className={m.mine ? "is-mine" : m.fromClient ? "is-client" : "is-team"}>
            <header><strong>{m.mine ? labels.you : m.author}</strong>{!m.fromClient && <span className="gp-portal-badge gp-mono">{labels.team}</span>}<time dateTime={m.created_at} suppressHydrationWarning>{fmt(m.created_at)}</time>{m.edited && <em>{labels.edited}</em>}</header>
            <p>{m.body ?? <em>{labels.removed}</em>}</p>
          </li>
        ))}
      </ol>
      <form className="gp-portal-compose" onSubmit={submit}>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder={labels.write} aria-label={labels.write} rows={3} maxLength={5000} required />
        <div className="gp-portal-compose-row">
          {sendError && <p className="gp-demo-msg" role="alert">{sendError}</p>}
          <button type="submit" className="gp-primary gp-portal-send" disabled={busy || !body.trim()}>{busy ? labels.sending : labels.send}<Send size={16} aria-hidden="true" /></button>
        </div>
      </form>
    </>
  );
}
