"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BellOff, CheckCheck } from "lucide-react";
import { rise } from "@/components/admin/motion";
import { formatStamp } from "@/lib/format";
import { announceUnread, kindInfo, type NotificationItem } from "@/components/admin/notification-kinds";

const markSeen = async (which: { id: string } | { through: string | null }) => {
  const res = await fetch("/api/admin/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(which) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Could not update notifications.");
  announceUnread(data.unread ?? 0);
};

/** Unseen notifications only: opening one or "Mark all as read" removes it from the list for good. */
export function NotificationsPanel() {
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const through = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/notifications", { cache: "no-store" })
      .then(async (res) => { const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || "Could not load notifications."); return data; })
      .then((data: { notifications: NotificationItem[]; unread: number; through: string | null }) => { if (active) { setItems(data.notifications); through.current = data.through; announceUnread(data.unread); } })
      .catch((err: Error) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, []);

  const markAll = async () => {
    setBusy(true); setError("");
    try { await markSeen({ through: through.current }); setItems([]); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const open = (id: string) => { setItems((list) => list?.filter((n) => n.id !== id) ?? null); markSeen({ id }).catch(() => {}); };

  return (
    <section className="ga-pad gx-page">
      <header className="ga-head gx-rise">
        <div><h1>Notifications</h1></div>
        {items && items.length > 0 && <button type="button" className="ga-btn ga-btn-ghost" onClick={markAll} disabled={busy}><CheckCheck size={15} />{busy ? "Marking…" : "Mark all as read"}</button>}
      </header>
      {error && <p role="alert" className="ga-error">{error}</p>}
      {items && !items.length && <div className="ga-empty gx-rise"><BellOff size={28} /><p>You&apos;re all caught up. New notifications will show here.</p></div>}
      {items && items.length > 0 && (
        <ul className="gx-notes">
          {items.map((n, i) => {
            const info = kindInfo(n.kind);
            return (
              <li key={n.id} className="gx-rise" style={rise(i)}>
                <Link href={n.href} onClick={() => open(n.id)} className={`gx-note gx-tone-${info.tone}`}>
                  <span className="gx-bell-icon"><info.Icon size={16} /></span>
                  <span className="gx-li-main"><strong>{n.title}</strong><small suppressHydrationWarning>{formatStamp(n.created_at)}</small></span>
                  <button type="button" className="ga-link-btn gx-note-seen" onClick={(e) => { e.preventDefault(); e.stopPropagation(); open(n.id); }}>Mark read</button>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
