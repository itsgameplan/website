"use client";

import { useState } from "react";
import type { Demo } from "@/lib/demos";
import type { HostingAction } from "@/lib/hosting/demo-hosting";
import { api, jsonInit } from "@/components/admin/credentials-box";

export type DemoChange = Exclude<HostingAction, "delete"> | "archive" | "restore";

/** What to ask first (only where people lose something), and what to say afterwards. */
const CHANGES: Record<DemoChange, { ask?: (d: Demo) => string; done: (title: string) => string }> = {
  deploy: { done: (t) => `“${t}” is being deployed again.` },
  disconnect: { ask: (d) => `Disconnect the repository from "${d.title}"? The demo stays as it is. New commits no longer update it until you reconnect.`, done: (t) => `“${t}” no longer follows its repository.` },
  reconnect: { done: (t) => `“${t}” follows its repository again, and the newest version is being deployed.` },
  unpublish: { ask: (d) => `Unpublish "${d.title}"? Nobody can open its address, guests included, until you publish it again.`, done: (t) => `“${t}” is being taken offline.` },
  publish: { done: (t) => `“${t}” is being published.` },
  archive: {
    ask: (d) => `Archive "${d.title}"? It leaves the Demos page and its guests lose access${d.hosting ? ", and its address closes," : ""} until you restore it. Nothing is deleted.`,
    done: (t) => `“${t}” is archived. Find it under Archived.`,
  },
  restore: { done: (t) => `“${t}” is back on the Demos page.` },
};

/** Runs one change on a demo. The error stays next to the button; the result goes to the page, as the card may move. */
export function useDemoChange(demo: Demo, onDone: (note: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = async (what: DemoChange) => {
    const { ask, done } = CHANGES[what];
    if (busy || (ask && !window.confirm(ask(demo)))) return;
    setBusy(true); setError("");
    try {
      const filing = what === "archive" || what === "restore";
      await api(`/api/admin/demos/${demo.id}/${filing ? "archive" : "hosting"}`, jsonInit("POST", filing ? { archived: what === "archive" } : { action: what }));
      onDone(done(demo.title));
    } catch (err) { setError(err instanceof Error ? err.message : "Could not change the demo."); }
    finally { setBusy(false); }
  };
  return { busy, error, change };
}
