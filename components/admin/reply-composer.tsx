"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, Link2, Mail, Send, Sparkles, TriangleAlert, X } from "lucide-react";

type Block = "disabled" | "not_connected" | "needs_reconnect" | "needs_send_permission";
type Context = {
  canSend: boolean; reason: Block | null; from: string | null; to: string; subject: string; quote: string;
  replies: { id: string; status: "SENDING" | "SENT" | "UNKNOWN"; sentBy: string | null; sentAt: string; gmailMessageId: string | null; subject: string }[];
};

const token = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");
const stamp = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const BLOCK_TEXT: Record<Block, string> = {
  disabled: "Sending from GamePlan isn't switched on in this workspace, so this opens your email app instead.",
  not_connected: "Connect your Gmail to send this reply from GamePlan. Nothing is sent unless you press Send.",
  needs_reconnect: "Your Gmail connection needs to be renewed before you can send from GamePlan.",
  needs_send_permission: "Allow GamePlan to send from your Gmail. It only ever sends a reply you write, when you press Send.",
};

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(body?.error ?? `Request failed (${res.status}).`), { reason: body?.reason as Block | undefined });
  return body as T;
}

/**
 * In-app reply to a website form message, sent from the signed-in member's own Gmail when they press Send.
 * Falls back to the member's email app (mailto) when sending from GamePlan isn't possible.
 */
export function ReplyComposer({ messageId, rtl, draft, onClose, onSent, mailto }: { messageId: number; rtl: boolean; draft?: string; onClose: () => void; onSent?: () => void; mailto: string }) {
  const [ctx, setCtx] = useState<Context | null>(null);
  const [loadError, setLoadError] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState<"send" | "connect" | null>(null);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const clientToken = useRef(token());
  const filled = useRef(false);
  const [used, setUsed] = useState(draft?.trim() ?? ""); // the AI draft already in the message

  const load = () => fetch(`/api/messages/${messageId}/reply`, { cache: "no-store" }).then((r) => json<Context>(r));
  useEffect(() => {
    let live = true;
    load().then((c) => {
      if (!live) return;
      setCtx(c);
      if (!filled.current) { filled.current = true; setSubject(c.subject); setBody(`${draft?.trim() ? `${draft.trim()}\n\n` : "\n\n"}${c.quote}`); }
    }).catch((e) => { if (live) setLoadError(e.message); });
    return () => { live = false; };
    // the composer loads once per open message; the draft only seeds the first body
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageId]);

  // a draft that arrives while the composer is open is offered, never put over what was typed
  const offered = draft?.trim() && draft.trim() !== used ? draft.trim() : "";
  const useDraft = () => {
    const quoteAt = ctx?.quote ? body.lastIndexOf(ctx.quote) : -1, own = (quoteAt >= 0 ? body.slice(0, quoteAt) : body).trim();
    if (own && own !== used && !confirm("Replace what you wrote with the AI draft?")) return;
    setBody(`${offered}\n\n${quoteAt >= 0 ? body.slice(quoteAt) : ""}`); setUsed(offered);
  };

  const allowSending = async () => {
    setBusy("connect"); setError("");
    try {
      const { url } = await json<{ url: string }>(await fetch("/api/admin/intelligence/gmail/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ send: true, returnTo: "/admin" }) }));
      if (!/^https:\/\/accounts\.google\.com\//.test(url)) throw new Error("Unexpected sign-in address. Please try again.");
      window.location.assign(url);
    } catch (e) { setError((e as Error).message); setBusy(null); }
  };

  const sendNow = async () => {
    setBusy("send"); setError("");
    try {
      await json(await fetch(`/api/messages/${messageId}/reply`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject, body, clientToken: clientToken.current }) }));
      setSentTo(ctx?.to ?? "");
      clientToken.current = token();
      setCtx(await load());
    } catch (e) {
      const reason = (e as { reason?: Block }).reason;
      if (reason && ctx) setCtx({ ...ctx, canSend: false, reason });
      setError((e as Error).message);
    } finally { setBusy(null); }
  };

  if (loadError) return <p className="ga-error" role="alert">{loadError}</p>;
  if (!ctx) return <p className="ga-muted ga-small" role="status">Opening reply…</p>;

  const history = ctx.replies.length > 0 && (
    <ul className="ga-reply-history" aria-label="Replies sent from GamePlan">
      {ctx.replies.map((r) => (
        <li key={r.id}>
          {r.status === "SENT" ? <CircleCheck size={14} aria-hidden="true" /> : <TriangleAlert size={14} aria-hidden="true" />}
          <span>{r.status === "SENT" ? "Replied" : r.status === "UNKNOWN" ? "Reply not confirmed (check Gmail Sent)" : "Sending"} by <strong>{r.sentBy ?? "a former member"}</strong> · {stamp(r.sentAt)}</span>
        </li>
      ))}
    </ul>
  );

  if (sentTo) {
    return (
      <div className="ga-compose">
        <p className="ga-note" role="status"><CircleCheck size={15} aria-hidden="true" /> Sent to {sentTo} from {ctx.from ?? "your Gmail"}. It&apos;s in your Gmail Sent folder too, and the message moves to Replied.</p>
        {history}
        <div className="ga-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => { onClose(); onSent?.(); }}>Done</button></div>
      </div>
    );
  }

  if (!ctx.canSend) {
    return (
      <div className="ga-compose">
        <p className="ga-muted ga-small">{BLOCK_TEXT[ctx.reason ?? "disabled"]}</p>
        {history}
        <div className="ga-actions">
          {ctx.reason && ctx.reason !== "disabled" && (
            <button type="button" className="ga-btn ga-btn-primary" onClick={allowSending} disabled={busy !== null}>
              <Link2 size={15} />{busy === "connect" ? "Opening Google…" : ctx.reason === "needs_send_permission" ? "Allow sending from Gmail" : ctx.reason === "needs_reconnect" ? "Reconnect Gmail" : "Connect Gmail"}
            </button>
          )}
          <a className="ga-btn ga-btn-ghost" href={mailto}><Mail size={15} />Open in my email app</a>
          <button type="button" className="ga-btn ga-btn-ghost" onClick={onClose}><X size={15} />Cancel</button>
        </div>
        {error && <p className="ga-error" role="alert">{error}</p>}
      </div>
    );
  }

  return (
    <form className="ga-compose" onSubmit={(e) => { e.preventDefault(); if (!busy) void sendNow(); }}>
      <dl className="ga-compose-meta">
        <div><dt>From</dt><dd>{ctx.from}</dd></div>
        <div><dt>To</dt><dd>{ctx.to}</dd></div>
      </dl>
      <label className="ga-draft">
        <span className="ga-label">Subject</span>
        <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} required />
      </label>
      <label className="ga-draft">
        <span className="ga-label">Message · plain text</span>
        <textarea dir={rtl ? "rtl" : "ltr"} rows={12} value={body} onChange={(e) => setBody(e.target.value)} maxLength={20000} required />
      </label>
      {offered && <div className="ga-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={useDraft} disabled={busy === "send"}><Sparkles size={15} />Use the AI draft</button></div>}
      {history}
      <div className="ga-actions">
        <button type="submit" className="ga-btn ga-btn-primary" disabled={busy !== null || !subject.trim() || !body.trim()}><Send size={15} />{busy === "send" ? "Sending…" : "Send"}</button>
        <button type="button" className="ga-btn ga-btn-ghost" onClick={onClose} disabled={busy === "send"}><X size={15} />Cancel</button>
      </div>
      {error && <p className="ga-error" role="alert">{error}</p>}
    </form>
  );
}
