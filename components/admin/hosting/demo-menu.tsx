"use client";

import { useId, useRef, type ToggleEvent } from "react";
import { Archive, ArchiveRestore, CloudOff, CloudUpload, Ellipsis, GitBranch, History, Link2, Link2Off, RefreshCw, SlidersHorizontal, Trash2, type LucideIcon } from "lucide-react";
import type { Demo } from "@/lib/demos";
import { isWorking } from "@/lib/hosting/view";
import { canRetry, hostingGone } from "@/components/admin/hosting/parts";
import type { DemoChange } from "@/components/admin/hosting/use-demo-change";

type Item = { label: string; Icon: LucideIcon; run?: () => void; href?: string; danger?: boolean; /** why it can't be used now */ why?: string };
export type MenuActions = { change: (what: DemoChange) => void; details: (settings: boolean) => void; deleteHosting: () => void; deleteDemo: () => void };

/** Which actions fit the demo as it is now. The server checks every one again. */
function itemsFor(demo: Demo, admin: boolean, on: MenuActions): Item[] {
  const h = demo.hosting, archived = Boolean(demo.archivedAt), won = Boolean(demo.converted);
  const open = h && !archived && !hostingGone(h) ? h : null;
  const all: (Item | false | null | undefined)[] = [
    h && { label: "Deployment details", Icon: History, run: () => on.details(false) },
    h && { label: "Open repository", Icon: GitBranch, href: h.repositoryUrl },
    open?.state === "ACTIVE" && !isWorking(open) && !canRetry(demo) && { label: "Redeploy", Icon: RefreshCw, run: () => on.change("deploy") },
    open?.state === "ACTIVE" && { label: "Disconnect repository", Icon: Link2Off, run: () => on.change("disconnect") },
    open?.state === "DISCONNECTED" && { label: "Reconnect repository", Icon: Link2, run: () => on.change("reconnect") },
    open && (open.state === "UNPUBLISHED" ? { label: "Publish", Icon: CloudUpload, run: () => on.change("publish") } : { label: "Unpublish", Icon: CloudOff, run: () => on.change("unpublish") }),
    admin && h && !hostingGone(h) && { label: "Edit deployment settings", Icon: SlidersHorizontal, run: () => on.details(true) },
    archived ? { label: "Restore", Icon: ArchiveRestore, run: () => on.change("restore") } : { label: "Archive", Icon: Archive, run: () => on.change("archive") },
    h && h.state !== "DELETED" && (admin || !won) && { label: h.state === "DELETING" ? "Delete hosting again…" : "Delete hosting…", Icon: CloudOff, danger: true, run: on.deleteHosting },
    { label: "Delete demo…", Icon: Trash2, danger: true, run: on.deleteDemo,
      why: won ? "It became a project, so its record is kept." : h && h.state !== "DELETED" ? "Delete its hosting first." : undefined },
  ];
  return all.filter((i): i is Item => Boolean(i));
}

/**
 * The "More" menu. A native popover: it sits above the card, closes on Escape and on a click outside, gives focus back
 * to its button, and Tab goes from the button into it.
 */
export function DemoMenu({ demo, admin, on }: { demo: Demo; admin: boolean; on: MenuActions }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const hide = () => menu.current?.hidePopover();
  // placed before the first paint: under the button, or above it when there is no room
  const place = (e: ToggleEvent<HTMLDivElement>) => {
    if (e.newState !== "open") return;
    window.requestAnimationFrame(() => {
      const at = button.current?.getBoundingClientRect(), box = menu.current;
      if (!at || !box) return;
      const { width, height } = box.getBoundingClientRect();
      box.style.left = `${Math.max(8, Math.min(at.right - width, window.innerWidth - width - 8))}px`;
      box.style.top = `${Math.max(8, at.bottom + 6 + height > window.innerHeight - 8 ? at.top - height - 6 : at.bottom + 6)}px`;
    });
    window.addEventListener("scroll", hide, { once: true, passive: true });
  };
  return (
    <>
      <button ref={button} type="button" className="ga-icon-btn" popoverTarget={id} aria-label={`More actions for ${demo.title}`} title="More"><Ellipsis size={15} aria-hidden="true" /></button>
      <div ref={menu} id={id} popover="auto" className="gx-menu" role="group" aria-label={`Actions for ${demo.title}`} onBeforeToggle={place}>
        {itemsFor(demo, admin, on).map(({ label, Icon, run, href, danger, why }) => href
          ? <a key={label} href={href} target="_blank" rel="noopener noreferrer" onClick={hide}><Icon size={15} aria-hidden="true" />{label}</a>
          // hidden first, so focus is back on the button before a dialog opens and remembers it
          : <button key={label} type="button" className={danger ? "is-danger" : ""} disabled={Boolean(why)} onClick={() => { hide(); run?.(); }}><Icon size={15} aria-hidden="true" /><span>{label}{why && <small>{why}</small>}</span></button>)}
      </div>
    </>
  );
}
