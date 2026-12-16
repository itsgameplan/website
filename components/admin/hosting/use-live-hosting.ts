"use client";

import { useEffect } from "react";
import type { Demo } from "@/lib/demos";
import { isWorking } from "@/lib/hosting/view";
import { api } from "@/components/admin/credentials-box";

export type LiveStatus = Pick<Demo, "id" | "url"> & { hosting: NonNullable<Demo["hosting"]> };
const SOON = 8_000, LATER = 30_000, PATIENCE = 5 * 60_000;

/** While one of these demos is building or being removed, asks for its status again. Only while the tab is visible. */
export function useLiveHosting(demos: Demo[], onStatus: (demos: LiveStatus[]) => void, reload: () => void) {
  const ids = demos.filter((d) => isWorking(d.hosting) || d.hosting?.exposed).map((d) => d.id).join(",");
  useEffect(() => {
    if (!ids) return;
    const since = Date.now();
    let live = true, asking = false, timer = 0;
    const next = () => {
      window.clearTimeout(timer);
      if (live && !document.hidden) timer = window.setTimeout(look, Date.now() - since > PATIENCE ? LATER : SOON);
    };
    const look = async () => {
      if (asking || !live) return;
      asking = true;
      try {
        const b = await api<{ demos: LiveStatus[] }>(`/api/admin/demo-hosting?ids=${ids}`);
        if (live) { onStatus(b.demos); if (b.demos.length < ids.split(",").length) reload(); } // one was deleted or given to someone else
      } catch { /* the next look may work */ }
      asking = false;
      next();
    };
    const seen = () => { if (document.hidden) window.clearTimeout(timer); else void look(); };
    document.addEventListener("visibilitychange", seen);
    next();
    return () => { live = false; window.clearTimeout(timer); document.removeEventListener("visibilitychange", seen); };
  }, [ids, onStatus, reload]);
}
