"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CloudOff } from "lucide-react";
import type { Demo } from "@/lib/demos";
import { api, jsonInit } from "@/components/admin/credentials-box";
import { DemoAddress } from "@/components/admin/hosting/parts";

/** Deleting the hosting can't be undone, so the demo's title has to be typed. The demo itself stays. */
export function DeleteHosting({ demo, folderGuests, onClose, onDone }: { demo: Demo; /** guests of the folder it is in */ folderGuests: number; onClose: () => void; onDone: (note: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  const guests = demo.guests.length + folderGuests;
  const projects = [...new Set([...(demo.converted ? [demo.converted.title] : []), ...demo.projects.map((p) => p.title)])];
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || typed !== demo.title) return;
    setBusy(true); setError("");
    try {
      await api(`/api/admin/demos/${demo.id}/hosting`, jsonInit("POST", { action: "delete", confirm: typed }));
      onDone(`The hosting of “${demo.title}” is being deleted.`);
      dialog.current?.close();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not delete the hosting."); setBusy(false); }
  };
  return (
    <dialog ref={dialog} className="gi-dialog" aria-labelledby="delete-hosting-title" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
      <h2 id="delete-hosting-title">Delete the hosting of “{demo.title}”?</h2>
      {demo.url && <DemoAddress url={demo.url} />}
      <ul className="gx-plain-list">
        <li>This address stops working for good.</li>
        <li>{guests ? `${guests} guest${guests === 1 ? " loses" : "s lose"} access to it.` : "No guests use it."}</li>
        {projects.length > 0 && <li>It is used by {projects.join(", ")}. {projects.length === 1 ? "That project shows" : "Those projects show"} it as not online.</li>}
        <li>Kept: the GitHub repository, every project and contract, and the record of what was accepted.</li>
      </ul>
      <form className="ga-form" onSubmit={submit}>
        <label><span>Type <strong>{demo.title}</strong> to confirm</span><input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus /></label>
        {error && <p className="ga-error" role="alert">{error}</p>}
        <div className="ga-actions">
          <button type="submit" className="ga-btn ga-btn-danger" disabled={busy || typed !== demo.title}><CloudOff size={15} aria-hidden="true" />{busy ? "Deleting…" : "Delete hosting"}</button>
          <button type="button" className="ga-btn ga-btn-ghost" onClick={() => dialog.current?.close()} disabled={busy}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}
