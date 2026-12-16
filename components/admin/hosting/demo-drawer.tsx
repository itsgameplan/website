"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Check, RotateCcw, X } from "lucide-react";
import type { Demo } from "@/lib/demos";
import type { DeploymentStatus, DeploymentView, HostingStatus, HostingView } from "@/lib/hosting/view";
import { formatStamp } from "@/lib/format";
import { api, jsonInit } from "@/components/admin/credentials-box";
import { canRetry, CommitLine, CopyLink, DemoAddress, hostingGone, HostingStatusLine, openAddress, privacyLabel, StatusChip } from "@/components/admin/hosting/parts";
import { BuildInputs, PrivacyChoice } from "@/components/admin/hosting/setting-inputs";
import { useDemoChange } from "@/components/admin/hosting/use-demo-change";

const STATUS: Record<DeploymentStatus, [HostingStatus["key"], string]> = { QUEUED: ["working", "Queued"], BUILDING: ["working", "Building"], READY: ["live", "Ready"], FAILED: ["failed", "Failed"], CANCELLED: ["off", "Cancelled"] };
const TRIGGER: Record<DeploymentView["trigger"], string> = { FIRST: "First version", PUSH: "New commit", REDEPLOY: "Deployed again", RETRY: "Tried again" };

/** Everything about one demo's deployment, in a side panel. Opened from the card's menu and by ?demo= in the address. */
export function DemoDrawer({ demo, admin, settings, onClose, onChanged }: { demo: Demo; admin: boolean; /** open the settings straight away */ settings: boolean; onClose: () => void; onChanged: (note: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const settingsPart = useRef<HTMLDetailsElement>(null);
  const [note, setNote] = useState(""); // the page's own note is behind this panel
  const changed = (text: string) => { setNote(text); onChanged(text); };
  const { busy, error, change } = useDemoChange(demo, changed);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    if (settings) settingsPart.current?.scrollIntoView({ block: "start" });
  }, [settings]);
  const h = demo.hosting, url = openAddress(demo), won = demo.converted;
  const projects = demo.projects.filter((p) => p.id !== won?.projectId);
  return (
    <dialog ref={dialog} className="gi-drawer" aria-labelledby="demo-drawer-title" onClose={onClose}>
      <div className="gi-drawer-inner">
        <header className="gi-drawer-head">
          <h2 id="demo-drawer-title">{demo.title}</h2>
          <button type="button" className="ga-icon-btn" onClick={() => dialog.current?.close()} aria-label="Close"><X size={16} aria-hidden="true" /></button>
        </header>
        {h && <HostingStatusLine hosting={h} archived={Boolean(demo.archivedAt)} />}
        {canRetry(demo) && <div><button type="button" className="ga-btn ga-btn-primary" onClick={() => change("deploy")} disabled={busy}><RotateCcw size={14} aria-hidden="true" />{busy ? "Starting…" : "Try again"}</button></div>}
        {error && <p className="ga-error" role="alert">{error}</p>}
        {note && <p className="ga-note gx-flat" role="status">{note}</p>}
        <dl className="gi-facts">
          <div className="is-wide"><dt>Address</dt><dd><DemoAddress url={url} />{url && <CopyLink url={url} title={demo.title} />}</dd></div>
          {h && <>
            <div className="is-wide"><dt>Repository</dt><dd><a className="gx-link" href={h.repositoryUrl} target="_blank" rel="noopener noreferrer">{h.repository}</a></dd></div>
            <div><dt>Branch</dt><dd>{h.branch}</dd></div>
            {h.rootDir && <div><dt>Folder</dt><dd>{h.rootDir}</dd></div>}
            <div><dt>Framework</dt><dd>{h.framework}</dd></div>
            {!hostingGone(h) && <div><dt>Who can open it</dt><dd>{privacyLabel(h)}</dd></div>}
            <div className="is-wide"><dt>{url ? "Live version" : "Last live version"}</dt><dd>{h.live && !hostingGone(h) ? <><CommitLine hosting={h} commit={h.live.commit} message={h.live.message} /><span className="ga-muted">{formatStamp(h.live.finishedAt ?? h.live.createdAt)}</span></> : "None"}</dd></div>
          </>}
          <div className="is-wide"><dt>Projects</dt><dd>
            {won && <span>{won.canOpen ? <Link className="gx-link" href={`/admin/projects/${won.projectId}`}>{won.title}</Link> : won.title} <span className="ga-muted">(made from this demo)</span></span>}
            {projects.map((p) => <Link key={p.id} className="gx-link" href={`/admin/projects/${p.id}?tab=demos`}>{p.title}</Link>)}
            {!won && !projects.length && "None"}
          </dd></div>
        </dl>
        {h && admin && !hostingGone(h) && (
          <details ref={settingsPart} className="gi-disclose gx-host-settings" open={settings}>
            <summary>Deployment settings</summary>
            {/* saved settings give a fresh form; the status updates in between leave what was typed alone */}
            <SettingsForm key={[h.branch, h.rootDir, h.buildCommand, h.outputDir, h.visibility].join("|")} id={demo.id} hosting={h} onSaved={() => changed(`The settings of “${demo.title}” are saved.`)} />
          </details>
        )}
        {h && <DeploymentHistory id={demo.id} hosting={h} open={Boolean(url)} />}
      </div>
    </dialog>
  );
}

function SettingsForm({ id, hosting: h, onSaved }: { id: number; hosting: HostingView; onSaved: () => void }) {
  const [visibility, setVisibility] = useState(h.visibility);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await api(`/api/admin/demos/${id}/hosting`, jsonInit("PATCH", { outputDir: h.outputDir, ...Object.fromEntries(new FormData(e.currentTarget)) }));
      onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save the settings."); }
    setBusy(false);
  };
  return (
    <form className="ga-form" onSubmit={submit}>
      <PrivacyChoice value={visibility} onChange={setVisibility} admin />
      <div className="ga-form-row">
        <label><span>Branch</span><input name="branch" required maxLength={250} defaultValue={h.branch} autoComplete="off" /></label>
        <label><span>Folder <em className="ga-muted">empty = the main folder</em></span><input name="rootDir" maxLength={200} defaultValue={h.rootDir} autoComplete="off" /></label>
      </div>
      <BuildInputs kind={h.kind} command={{ name: "buildCommand", defaultValue: h.buildCommand }} output={{ name: "outputDir", defaultValue: h.outputDir }} />
      <p className="ga-muted ga-small">A new branch, folder or build setting starts a new build. The current version stays online until it is ready.</p>
      {error && <p className="ga-error" role="alert">{error}</p>}
      <div><button type="submit" className="ga-btn ga-btn-primary" disabled={busy}><Check size={15} aria-hidden="true" />{busy ? "Saving…" : "Save settings"}</button></div>
    </form>
  );
}

function DeploymentHistory({ id, hosting: h, open }: { id: number; hosting: HostingView; open: boolean }) {
  const [list, setList] = useState<DeploymentView[] | null>(null);
  const [error, setError] = useState("");
  const version = `${h.latest?.id}:${h.latest?.status}:${h.live?.id}`; // read again when something changed
  useEffect(() => {
    let live = true;
    api<{ deployments: DeploymentView[] }>(`/api/admin/demos/${id}/hosting`).then((b) => { if (live) { setList(b.deployments); setError(""); } }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [id, version]);
  return (
    <section className="gi-drawer-section" aria-labelledby="demo-history">
      <h3 id="demo-history">History</h3>
      {error && <p className="ga-error" role="alert">{error}</p>}
      {!list && !error && <p className="ga-muted" role="status">Loading…</p>}
      {list?.length === 0 && <p className="gx-empty-line">Nothing was deployed yet.</p>}
      <ul className="gi-links">
        {list?.map((d) => (
          <li key={d.id}>
            <div className="gi-link-main">
              <CommitLine hosting={h} commit={d.commit} message={d.message} />
              <span className="ga-muted ga-small">{TRIGGER[d.trigger]}{d.branch !== h.branch && ` on ${d.branch}`}{d.by && ` by ${d.by}`} · {formatStamp(d.createdAt)}</span>
              {d.failure && <span className="ga-small gx-host-bad">{d.failure}</span>}
            </div>
            <span className="gx-host-marks">{d.live && !hostingGone(h) && <span className="ga-pill">{open ? "Live now" : "Last live"}</span>}<StatusChip tone={STATUS[d.status][0]}>{STATUS[d.status][1]}</StatusChip></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
