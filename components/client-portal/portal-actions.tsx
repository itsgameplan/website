"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Send } from "lucide-react";

/** Ends the client session and returns to the sign-in page. */
export function SignOutButton({ locale, label }: { locale: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="gp-portal-signout gp-mono" disabled={busy}
      onClick={async () => { setBusy(true); await fetch("/api/client/logout", { method: "POST" }).catch(() => {}); router.replace(`/${locale}/client`); router.refresh(); }}>
      <LogOut size={14} aria-hidden="true" />{label}
    </button>
  );
}

/** The client's message box in their project's discussion. */
export function DiscussionForm({ projectId, placeholder, send, sending, signInAgain }: { projectId: string; placeholder: string; send: string; sending: string; signInAgain: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/client/projects/${projectId}/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) { setError(signInAgain); return; }
      if (!res.ok) throw new Error(data.error || "Could not send your message.");
      setBody("");
      router.refresh();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  return (
    <form className="gp-portal-compose" onSubmit={submit}>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder={placeholder} aria-label={placeholder} rows={3} maxLength={5000} required />
      <div className="gp-portal-compose-row">
        {error && <p className="gp-demo-msg" role="alert">{error}</p>}
        <button type="submit" className="gp-primary gp-portal-send" disabled={busy || !body.trim()}>{busy ? sending : send}<Send size={16} aria-hidden="true" /></button>
      </div>
    </form>
  );
}
