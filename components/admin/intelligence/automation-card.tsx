"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Bot, RefreshCw } from "lucide-react";
import { call, ErrorNote, OkNote, send, Tag, useApi } from "@/components/admin/intelligence/shared";
import type { AutomationMode } from "@/lib/intelligence/types";

type Automation = {
  mode: AutomationMode; portalMessages: boolean; teamDiscussion: boolean; canEdit: boolean; hasApprovedPlan: boolean; aiOn: boolean; autoAllowed: boolean; autoToday: number; autoPerDay: number;
  waiting: { total: number; budget: number; failed: number };
};
const MODES: { id: AutomationMode; name: string; help: string }[] = [
  { id: "DISABLED", name: "Off", help: "The AI does not read this project's messages." },
  { id: "REVIEW_ONLY", name: "Suggest only", help: "The AI proposes tasks and changes. A person approves each one." },
  { id: "AUTO_CREATE_SAFE_TASKS", name: "Create clear tasks automatically", help: "Clear client requests that the approved plan covers become tasks. Scope, money, dates, possible duplicates and anything unclear still wait for a person." },
];

/** What the AI may do with this project's messages (Communications tab). */
export function AutomationCard({ projectId }: { projectId: string }) {
  const url = `/api/admin/intelligence/projects/${projectId}/automation`;
  const { data, error, reload } = useApi<Automation>(url);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const [chosen, setChosen] = useState<AutomationMode | null>(null);
  if (!data) return error ? <ErrorNote message={error} /> : null;
  const mode = chosen ?? data.mode;

  const run = async (work: () => Promise<string>) => {
    setBusy(true); setMsg({ ok: "", err: "" });
    try { const ok = await work(); setMsg({ ok, err: "" }); reload(); }
    catch (e) { setMsg({ ok: "", err: (e as Error).message }); }
    setBusy(false);
  };
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    // switched off, the two boxes are not on screen: what was chosen stays for when it is switched on again
    const channels = mode === "DISABLED" ? { portalMessages: data.portalMessages, teamDiscussion: data.teamDiscussion } : { portalMessages: f.get("portal") === "on", teamDiscussion: f.get("team") === "on" };
    void run(async () => { await call(url, send("PUT", { mode, ...channels })); setChosen(null); return "Saved. It applies to messages from now on."; });
  };
  const retry = () => run(async () => { const r = await call<{ queued: number }>(url, send("POST")); return r.queued ? "The waiting messages will be read again shortly." : "Nothing is waiting any more."; });
  const { waiting } = data;

  return (
    <section className="gp-section gx-glass gi-section">
      <header className="gx-card-head">
        <span className="gx-card-icon"><Bot size={16} /></span><h2>AI and client messages</h2>
        <span className="gx-push"><Tag tone={data.mode === "AUTO_CREATE_SAFE_TASKS" ? "green" : data.mode === "DISABLED" ? "muted" : "blue"}>{MODES.find((m) => m.id === data.mode)?.name}</Tag></span>
      </header>
      {!data.aiOn && <p className="ga-small ga-muted gi-lead">The AI is switched off for the whole workspace, so messages are not read for now.</p>}
      <form onSubmit={save}>
        <fieldset className="gi-modes" disabled={!data.canEdit || busy}>
          <legend className="gi-sr">What the AI may do</legend>
          {MODES.map((m) => (
            <label key={m.id} className="gi-check"><input type="radio" name="mode" value={m.id} checked={mode === m.id} onChange={() => setChosen(m.id)} />
              <span><strong>{m.name}</strong><small className="ga-muted">{m.help}</small></span></label>
          ))}
        </fieldset>
        {mode === "AUTO_CREATE_SAFE_TASKS" && (
          <ul className="gi-notes ga-small ga-muted">
            <li>New tasks get no due date and no assignee. Automatic today: {data.autoToday} of at most {data.autoPerDay}.</li>
            {!data.hasApprovedPlan && <li><strong>This project has no approved plan</strong>, so the AI cannot check the scope and every request will wait for review. <Link href={`/admin/projects/${projectId}?tab=tasks&plan=new`}>Add a plan</Link></li>}
            {!data.autoAllowed && <li><strong>Automatic tasks are switched off for the whole workspace.</strong> Until an administrator turns them on, this works like &ldquo;Suggest only&rdquo;.</li>}
          </ul>
        )}
        {mode !== "DISABLED" && (
          <fieldset className="gi-modes" disabled={!data.canEdit || busy} key={`${data.portalMessages}${data.teamDiscussion}`}>
            <legend className="ga-small ga-muted">Besides email shared with this project, also read</legend>
            <label className="gi-check"><input type="checkbox" name="portal" defaultChecked={data.portalMessages} /><span><strong>Client portal messages</strong><small className="ga-muted">What clients write in this project&apos;s discussion.</small></span></label>
            <label className="gi-check"><input type="checkbox" name="team" defaultChecked={data.teamDiscussion} /><span><strong>Team discussion</strong><small className="ga-muted">Comments by the team, internal ones included. They only lead to suggestions, never to automatic tasks.</small></span></label>
          </fieldset>
        )}
        {data.canEdit ? <button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button> : <p className="ga-small ga-muted">Only people who can edit this project can change this.</p>}
      </form>
      {waiting.total > 0 && (
        <div className="gi-waiting" role="status">
          <span>{waiting.total} {waiting.total === 1 ? "message is" : "messages are"} waiting to be read{waiting.budget ? ": the AI budget is used up" : waiting.failed ? ": the AI could not be reached" : ""}.</span>
          {data.canEdit && <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" onClick={retry} disabled={busy}><RefreshCw size={13} />Try again now</button>}
        </div>
      )}
      <OkNote message={msg.ok} />
      <ErrorNote message={msg.err} />
    </section>
  );
}
