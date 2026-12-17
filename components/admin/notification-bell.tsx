"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, Check, ChevronRight } from "lucide-react";
import { announceUnread, summarise, type NotificationGroup } from "@/components/admin/notification-kinds";

/**
 * The bell: a small menu that sums up unseen notifications by type ("6 new tasks, 2 new messages").
 * Closing it (bell again, Escape, a click outside, or following a link) marks everything as seen.
 */
export function NotificationBell({ unread, onUnread }: { unread: number; onUnread: (n: number) => void }) {
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<NotificationGroup[] | null>(null);
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const hadUnread = useRef(false);
  const through = useRef<string | null>(null); // the newest one shown: what arrives while the menu is open stays unseen

  const close = () => {
    setOpen(false);
    if (!hadUnread.current) return;
    hadUnread.current = false;
    onUnread(0);
    fetch("/api/admin/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ through: through.current }) })
      .then((res) => (res.ok ? res.json() : null)).then((data) => { if (data) { onUnread(data.unread ?? 0); announceUnread(data.unread ?? 0); } }).catch(() => {});
  };
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });

  const toggle = () => {
    if (open) { close(); return; }
    setOpen(true); setError("");
    fetch("/api/admin/notifications", { cache: "no-store" })
      .then(async (res) => { const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || "Could not load notifications."); return data; })
      .then((data: { groups: NotificationGroup[]; unread: number; through: string | null }) => { setGroups(data.groups); through.current = data.through; hadUnread.current = data.unread > 0; onUnread(data.unread); })
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (root.current && !root.current.contains(e.target as Node)) closeRef.current(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const lines = groups ? summarise(groups) : [];
  return (
    <div className="gx-bell" ref={root}>
      <button type="button" className="gx-icon-round" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-expanded={open} aria-haspopup="dialog" onClick={toggle}>
        <Bell size={18} />{unread > 0 && <i className="gx-bell-dot" />}
      </button>
      {open && (
        <div className="gx-bell-pop" role="dialog" aria-label="Notification summary">
          <header><strong>Notifications</strong>{unread > 0 && <span className="gx-count-pill">{unread}</span>}</header>
          {error ? <p className="ga-error">{error}</p> : !groups ? <p className="ga-muted ga-small">Loading…</p> : lines.length ? (
            <ul>
              {lines.map(({ info, count, href }) => (
                <li key={info.key}>
                  <Link href={href} onClick={close} className={`gx-bell-line gx-tone-${info.tone}`}>
                    <span className="gx-bell-icon"><info.Icon size={16} /></span>
                    <span>You have <b>{count}</b> {count === 1 ? info.one : info.many}</span>
                    <ChevronRight size={15} className="gx-push" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="gx-bell-empty"><Check size={16} />You&apos;re all caught up.</p>}
          <footer><Link href="/admin/notifications" onClick={close}>Open notifications</Link><span className="ga-small ga-muted">Closing marks these as seen</span></footer>
        </div>
      )}
    </div>
  );
}
