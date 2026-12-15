"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { AppUser } from "@/lib/permissions";
import { rise } from "@/components/admin/motion";
import { ErrorLine, api, initials, json, type Detail } from "@/components/admin/workspace-shared";
import { formatStamp } from "@/lib/format";

/** One discussion message as GET /api/admin/projects/:id/comments returns it (can_edit / can_delete come from the server). */
type Comment = {
  id: string; body: string | null; author_name: string | null; author_id: string | null; from_client: boolean; client_visible: boolean;
  created_at: string; edited_at: string | null; deleted_at: string | null; mentions: string[];
  attachments: { id: string; name: string | null; removed: boolean }[]; can_edit: boolean; can_delete: boolean;
};
type Page = { comments: Comment[]; hasMore: boolean; nextCursor: string | null; reached?: boolean };

const order = (a: Comment, b: Comment) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : BigInt(a.id) < BigInt(b.id) ? -1 : 1);
/** Union by id (the newer copy wins), oldest first: what is on screen only grows, so nothing loaded is ever dropped. */
const merge = (current: Comment[], incoming: Comment[]) => {
  const byId = new Map(current.map((c) => [c.id, c]));
  for (const c of incoming) byId.set(c.id, c);
  return [...byId.values()].sort(order);
};
/** A notification link ends in #comment-ID. */
const hashTarget = () => (typeof window === "undefined" ? null : /^#comment-([1-9]\d{0,18})$/.exec(window.location.hash)?.[1] ?? null);

export function Discussion({ id, members }: { id: string; members: Detail["members"]; user: AppUser }) {
  const base = `/api/admin/projects/${id}/comments`;
  const [thread, setThread] = useState<{ items: Comment[]; cursor: string | null } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [notice, setNotice] = useState<{ id: string | null; message: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [body, setBody] = useState(""); const [mentions, setMentions] = useState<string[]>([]); const [file, setFile] = useState<File | null>(null); const [fileKey, setFileKey] = useState(0);
  const [posting, setPosting] = useState(false);
  const target = useRef<string | null>(null);
  const scrolled = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  /** what the next render should show: the newest message, or the same messages as before older ones were added above */
  const keep = useRef<"newest" | number | null>("newest");
  const mentionMatch = body.match(/@([^@\n]*)$/);

  // First load: the newest page, or, when the URL points at a comment (#comment-ID), everything from that comment on.
  useEffect(() => {
    let active = true;
    target.current = hashTarget(); scrolled.current = false;
    const around = target.current;
    api<Page>(around ? `${base}?around=${around}` : base)
      .catch((err: Error) => (around ? api<Page>(base) : Promise.reject(err)))
      .then((page) => { if (active) { setThread({ items: page.comments, cursor: page.hasMore ? page.nextCursor : null }); setLoadError(""); } })
      .catch((err: Error) => { if (active) setLoadError(err.message); });
    return () => { active = false; };
  }, [base]);

  // Scroll to the comment a notification pointed at, once it is on screen.
  useEffect(() => {
    if (!thread || !target.current || scrolled.current) return;
    const el = document.getElementById(`comment-${target.current}`);
    if (!el) return;
    scrolled.current = true;
    el.scrollIntoView({ block: "center" });
    el.classList.add("gx-comment-flash");
  }, [thread]);

  // open at the newest message and follow your own new one; loading older messages must not move what is being read
  useLayoutEffect(() => {
    const box = list.current;
    if (!thread || !box || keep.current === null) return;
    if (keep.current === "newest") { if (!target.current) box.scrollTop = box.scrollHeight; }
    else box.scrollTop = box.scrollHeight - keep.current;
    keep.current = null;
  }, [thread]);

  const refreshNewest = useCallback(async () => {
    const page = await api<Page>(base);
    target.current = null; keep.current = "newest";
    setThread((t) => !t || t.items.some((c) => page.comments.some((n) => n.id === c.id))
      ? { items: merge(t?.items ?? [], page.comments), cursor: t ? t.cursor : page.hasMore ? page.nextCursor : null }
      : { items: page.comments, cursor: page.hasMore ? page.nextCursor : null }); // a burst of new messages: start again from the newest
  }, [base]);

  const loadEarlier = async () => {
    if (!thread?.cursor || loadingMore) return;
    setLoadingMore(true); setNotice(null);
    try {
      const page = await api<Page>(`${base}?before=${encodeURIComponent(thread.cursor)}`);
      if (list.current) keep.current = list.current.scrollHeight - list.current.scrollTop;
      setThread((t) => (t ? { items: merge(t.items, page.comments), cursor: page.hasMore ? page.nextCursor : null } : t));
    } catch (err) { setNotice({ id: null, message: (err as Error).message }); } finally { setLoadingMore(false); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (posting || !body.trim()) return;
    setPosting(true); setNotice(null);
    let uploadedId: string | null = null;
    try {
      if (file) { const form = new FormData(); form.set("file", file); uploadedId = (await api<{ id: string }>(`/api/admin/projects/${id}/documents`, { method: "POST", body: form })).id; }
      await api(base, json("POST", { body, mentionIds: mentions, documentIds: uploadedId ? [uploadedId] : [] }));
      uploadedId = null;
      setBody(""); setMentions([]); setFile(null); setFileKey((k) => k + 1);
      await refreshNewest().catch(() => {});
    } catch (err) {
      // the comment did not go through, so the file uploaded for it must not be left behind
      if (uploadedId) await api(`/api/admin/projects/${id}/documents/${uploadedId}`, { method: "DELETE" }).catch(() => {});
      setNotice({ id: null, message: (err as Error).message });
    } finally { setPosting(false); }
  };

  const save = async (c: Comment) => {
    if (!editing || busyId) return;
    if (!editing.text.trim()) { setNotice({ id: c.id, message: "A comment can't be empty. Delete it instead." }); return; }
    setBusyId(c.id); setNotice(null);
    try { await api(`${base}/${c.id}`, json("PATCH", { body: editing.text })); setEditing(null); setThread((t) => (t ? { ...t, items: t.items.map((x) => (x.id === c.id ? { ...x, body: editing.text.trim(), edited_at: new Date().toISOString() } : x)) } : t)); }
    catch (err) { setNotice({ id: c.id, message: (err as Error).message }); } finally { setBusyId(null); }
  };

  const remove = async (c: Comment) => {
    if (busyId || !confirm("Delete this comment? It disappears for everyone, the client included.")) return;
    setBusyId(c.id); setNotice(null);
    try {
      await api(`${base}/${c.id}`, { method: "DELETE" });
      setThread((t) => (t ? { ...t, items: t.items.map((x) => (x.id === c.id ? { ...x, body: null, deleted_at: new Date().toISOString(), attachments: [], mentions: [], can_edit: false, can_delete: false } : x)) } : t));
    } catch (err) { setNotice({ id: c.id, message: (err as Error).message }); } finally { setBusyId(null); }
  };

  const items = thread?.items ?? [];
  return <div className="gp-section gx-glass"><h2>Discussion</h2>
    <ErrorLine message={loadError} />
    {!thread && !loadError && <p className="gx-empty-line" role="status">Loading the discussion…</p>}
    {thread && !items.length && <p className="gx-empty-line">No comments yet. Start the conversation below.</p>}
    <div className="gx-comment-list" ref={list} tabIndex={items.length ? 0 : undefined} role="region" aria-label="Messages">
    {thread?.cursor && <div className="gx-comment-earlier"><button type="button" className="ga-btn ga-btn-ghost" onClick={loadEarlier} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load earlier messages"}</button></div>}
    {notice && notice.id === null && <ErrorLine message={notice.message} />}
    {items.map((c, i) => {
      const deleted = Boolean(c.deleted_at); const editingThis = editing?.id === c.id; const busy = busyId === c.id;
      return <article className="gp-card gx-comment gx-rise" style={rise(i < 8 ? i : 0)} id={`comment-${c.id}`} key={c.id}>
        <header><span className="gp-avatar">{initials(c.author_name || "?")}</span><strong>{c.author_name || "Former member"}</strong>{c.from_client && <span className="gx-client-badge">Client</span>}{!c.client_visible && !deleted && <span className="gx-client-badge gx-comment-private" title="Not shown to the client in the portal">Team only</span>} <small suppressHydrationWarning><time dateTime={c.created_at}>{formatStamp(c.created_at)}</time>{c.edited_at && !deleted && <em className="gx-comment-edited"> · edited</em>}</small></header>
        {editingThis
          ? <form className="gx-comment-edit" onSubmit={(e) => { e.preventDefault(); void save(c); }}>
              <textarea value={editing.text} onChange={(e) => setEditing({ id: c.id, text: e.target.value })} rows={3} maxLength={5000} required autoFocus aria-label="Edit comment" disabled={busy} />
              <div className="gx-comment-actions"><button className="ga-btn ga-btn-primary" disabled={busy || !editing.text.trim()}>{busy ? "Saving…" : "Save"}</button><button type="button" className="ga-btn ga-btn-ghost" disabled={busy} onClick={() => { setEditing(null); setNotice(null); }}>Cancel</button></div>
            </form>
          : <p className={deleted ? "gx-comment-deleted" : undefined}>{deleted ? "Comment deleted." : c.body}</p>}
        {!deleted && c.attachments.map((a) => a.removed ? <span className="ga-muted ga-small" key={a.id}>Attachment removed</span> : <a key={a.id} href={`/api/admin/projects/${id}/documents/${a.id}`} target="_blank" rel="noopener noreferrer">{a.name}</a>)}
        {!editingThis && (c.can_edit || c.can_delete) && <div className="gx-comment-actions">
          {c.can_edit && <button type="button" className="ga-link-btn" disabled={busy} onClick={() => { setNotice(null); setEditing({ id: c.id, text: c.body ?? "" }); }}>Edit</button>}
          {c.can_delete && <button type="button" className="ga-link-btn ga-link-danger" disabled={busy} onClick={() => void remove(c)}>{busy ? "Deleting…" : "Delete"}</button>}
        </div>}
        {notice?.id === c.id && <ErrorLine message={notice.message} />}
      </article>;
    })}
    </div>
    <form onSubmit={submit} className="gp-form"><label>New comment<textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} required maxLength={5000} disabled={posting} placeholder="Share an update. Type @ to mention a teammate." aria-describedby="gp-comment-audience" /></label><small id="gp-comment-audience" className="ga-muted">Clients with portal access to this project can read this discussion.</small>{mentionMatch && <label>Mention teammates<select value="" onChange={(e) => { const member = members.find((m) => m.id === e.target.value); if (member) { setMentions([...new Set([...mentions, member.id])]); setBody(body.slice(0, body.length - mentionMatch[0].length) + `@${member.name} `); } }}><option value="">Select teammate</option>{members.filter((m) => m.name.toLowerCase().includes(mentionMatch[1].toLowerCase())).map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}</select></label>}<div className="gp-chips">{mentions.map((m) => <button type="button" className="gp-pill" key={m} onClick={() => setMentions(mentions.filter((mid) => mid !== m))}>@{members.find((member) => member.id === m)?.name} ×</button>)}</div><label>Attachment<input key={fileKey} type="file" disabled={posting} accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.png,.jpg,.jpeg,.webp" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label><button className="ga-btn ga-btn-primary" disabled={posting || !body.trim()}>{posting ? "Posting…" : "Post comment"}</button></form></div>;
}
