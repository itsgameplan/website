"use client";

import { useEffect, useState } from "react";
import { CircleCheck, GitBranch, Lock, RefreshCw, Search, TriangleAlert } from "lucide-react";
import type { approvedRepositories, Inspection } from "@/lib/hosting/repositories";
import type { HostingView } from "@/lib/hosting/view";
import { formatStamp } from "@/lib/format";
import { api } from "@/components/admin/credentials-box";
import { BuildInputs, PrivacyChoice } from "@/components/admin/hosting/setting-inputs";

type Repo = Awaited<ReturnType<typeof approvedRepositories>>[number];
type Answer<T> = { key: string; data?: T; error?: string };
const failed = (e: unknown) => (e instanceof Error ? e.message : "Could not read GitHub.");

/**
 * The GitHub part of the New demo form: choose a repository, see how it would be deployed, choose who can open it.
 * Its values are ordinary form fields, so the form around it sends them. Each answer carries the question it belongs to,
 * so a slow answer about another repository, branch or folder is never shown or deployed.
 */
export function RepositoryFields({ active, admin, privateReady, requestKey, onReady }: { active: boolean; admin: boolean; privateReady: boolean; requestKey: string; onReady: (ready: boolean) => void }) {
  const [repo, setRepo] = useState<Repo | null>(null);
  const [picking, setPicking] = useState(false); // "Change" was used: focus goes to the search
  const [branch, setBranch] = useState(""); // "" = the server's choice
  const [folder, setFolder] = useState("");
  const [again, setAgain] = useState(0);
  const [answer, setAnswer] = useState<Answer<Inspection> | null>(null);
  const [visibility, setVisibility] = useState<HostingView["visibility"]>("PRIVATE");
  const [build, setBuild] = useState<{ buildCommand: string; outputDir: string } | null>(null); // null = as detected

  const id = repo?.id, path = folder.trim();
  const key = [id, branch, path, again].join("|");
  useEffect(() => {
    if (!id || !active) return;
    let live = true;
    const timer = window.setTimeout(() => {
      const q = new URLSearchParams({ id, ...(branch ? { branch } : {}), ...(path ? { folder: path } : {}) });
      api<Inspection>(`/api/admin/demo-hosting/repositories?${q}`)
        .then((data) => { if (live) setAnswer({ key, data }); })
        .catch((e) => { if (live) setAnswer((before) => ({ key, error: failed(e), data: before?.data })); }); // the branches stay, to choose another
    }, path ? 500 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [id, branch, path, key, active]);

  const current = answer?.key === key ? answer : null;
  const found = current && !current.error ? current.data ?? null : null;
  const known = answer?.data; // the last answer about this repository, shown while the next one loads
  const detection = found?.detection;
  const settings = build ?? { buildCommand: detection?.buildCommand ?? "", outputDir: detection?.outputDir ?? "" };
  const changed = Boolean(build && detection && (build.buildCommand.trim() !== detection.buildCommand || build.outputDir.trim() !== detection.outputDir));
  // an unrecognised repository can still be a plain website: an admin may say how it is built
  const byHand = admin && detection?.kind === null && detection.framework === "Unknown";
  const deployable = Boolean(detection && (detection.kind || (byHand && changed)));
  const ready = deployable && (visibility === "PUBLIC" || privateReady);
  useEffect(() => onReady(ready), [ready, onReady]);

  const choose = (next: Repo | null) => { setRepo(next); setPicking(!next); setBranch(""); setFolder(""); setAnswer(null); setBuild(null); };

  return (
    <fieldset className="gx-repo" aria-label="Deploy from GitHub" disabled={!active} hidden={!active}>
      <input type="hidden" name="source" value="github" />
      <input type="hidden" name="requestKey" value={requestKey} />
      <section className="ga-form" aria-labelledby="repo-step">
        <h3 id="repo-step">Repository</h3>
        {!repo ? <RepositorySearch active={active} autoFocus={picking} onPick={choose} /> : <>
          <input type="hidden" name="repositoryId" value={repo.id} />
          {found && <><input type="hidden" name="branch" value={found.branch} /><input type="hidden" name="rootDir" value={found.rootDir} /></>}
          {changed && <><input type="hidden" name="buildCommand" value={settings.buildCommand} /><input type="hidden" name="outputDir" value={settings.outputDir} /></>}
          <p className="gx-repo-chosen"><GitBranch size={15} aria-hidden="true" /><strong>{repo.owner}/{repo.name}</strong><button type="button" className="ga-link-btn" onClick={() => choose(null)} autoFocus>Change</button></p>
          {known && (
            <div className="ga-form-row">
              <label><span>Branch</span>
                <select value={branch || known.branch} onChange={(e) => setBranch(e.target.value)}>
                  {[...new Set([branch || known.branch, ...known.branches])].map((b) => <option key={b}>{b}</option>)}
                </select>
              </label>
              <label><span>Folder <em className="ga-muted">only if the website is not in the main folder</em></span><input value={folder} onChange={(e) => setFolder(e.target.value)} maxLength={200} placeholder="apps/web" autoComplete="off" spellCheck={false} /></label>
            </div>
          )}
          {found?.branchNote && <p className="ga-muted ga-small">{found.branchNote}</p>}
          {detection && detection.folders.length > 0 && (
            <div className="gx-folder-tips" role="group" aria-label="Folders that look like a website">
              <span className="ga-muted ga-small">Folders that look like a website:</span>
              {detection.folders.map((f) => <button type="button" key={f} className="ga-btn ga-btn-ghost gx-chip-btn" onClick={() => setFolder(f)}>{f}</button>)}
            </div>
          )}
        </>}
      </section>

      {repo && (
        <section className="ga-form" aria-labelledby="check-step">
          <h3 id="check-step">Check</h3>
          <div role="status" className="gx-check">
            {!current && <p className="ga-muted"><RefreshCw size={14} className="ga-spin" aria-hidden="true" /> Checking the repository…</p>}
            {found && detection && <>
              <p className={detection.kind ? "gx-check-ok" : "gx-host-bad"}>{detection.kind ? <CircleCheck size={16} aria-hidden="true" /> : <TriangleAlert size={16} aria-hidden="true" />}<span>{detection.kind ? `This can be deployed. ${detection.framework}${detection.kind === "WORKER" ? ", with a server" : ""}.` : detection.reason ?? "This repository can't be deployed automatically."}</span></p>
              <p className="ga-muted ga-small">Latest commit: <code>{found.commit.sha.slice(0, 7)}</code> {found.commit.message.split("\n")[0]}{found.commit.date && ` · ${formatStamp(found.commit.date)}`}</p>
              {detection.warnings.map((w) => <p key={w} className="ga-small"><TriangleAlert size={14} aria-hidden="true" /><span>{w}</span></p>)}
            </>}
          </div>
          {current?.error && <p className="ga-error" role="alert">{current.error} <button type="button" className="ga-link-btn" onClick={() => setAgain((n) => n + 1)}>Check again</button></p>}
          {detection && (detection.kind || byHand) && <>
            {admin && (
              <details className="gi-disclose">
                <summary>Advanced settings{changed && " (changed)"}</summary>
                <div className="ga-form">
                  <p className="ga-muted ga-small">{byHand ? "If this is a static website, say how it is built and which folder holds the result." : "Found automatically. Change them only if the build needs it."}</p>
                  <BuildInputs kind={detection.kind} command={{ value: settings.buildCommand, onChange: (e) => setBuild({ ...settings, buildCommand: e.target.value }) }} output={{ value: settings.outputDir, onChange: (e) => setBuild({ ...settings, outputDir: e.target.value }) }} />
                  {changed && <div><button type="button" className="ga-link-btn" onClick={() => setBuild(null)}>Use the detected settings</button></div>}
                </div>
              </details>
            )}
            <PrivacyChoice value={visibility} onChange={setVisibility} admin={admin} privateReady={privateReady} />
          </>}
          {ready && found && <p className="gx-deploy-summary">Deploys <strong>{repo.owner}/{repo.name}</strong>, branch <strong>{found.branch}</strong>{found.rootDir && <>, folder <strong>{found.rootDir}</strong></>}. {visibility === "PUBLIC" ? "Anyone with the link can open it." : "Only people with access can open it."}</p>}
        </section>
      )}
    </fieldset>
  );
}

/** Approved repositories, searched on the server after a short pause in typing. */
function RepositorySearch({ active, autoFocus, onPick }: { active: boolean; autoFocus: boolean; onPick: (r: Repo) => void }) {
  const [search, setSearch] = useState("");
  const [answer, setAnswer] = useState<Answer<Repo[]> | null>(null);
  const key = search.trim();
  useEffect(() => {
    if (!active) return;
    let live = true;
    const timer = window.setTimeout(() => {
      api<{ repositories: Repo[] }>(`/api/admin/demo-hosting/repositories?${new URLSearchParams({ search: key })}`)
        .then((b) => { if (live) setAnswer({ key, data: b.repositories }); })
        .catch((e) => { if (live) setAnswer({ key, error: failed(e) }); });
    }, key ? 300 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [key, active]);
  const list = answer?.data;
  return (
    <>
      <div className="ga-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search repositories" placeholder="Search repositories" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus={autoFocus} /></div>
      {answer?.error && <p className="ga-error" role="alert">{answer.error}</p>}
      <p className="ga-muted ga-small" role="status">{answer?.key !== key ? "Searching…" : list?.length === 0 ? "No approved repository matches. An admin approves repositories in Settings." : list && list.length >= 50 ? "The first 50 are shown. Type more to narrow the list." : ""}</p>
      {list && list.length > 0 && (
        <ul className="gx-repo-list" aria-label="Approved repositories">
          {list.map((r) => <li key={r.id}><button type="button" onClick={() => onPick(r)}><span>{r.owner}/<strong>{r.name}</strong></span>{r.private && <small><Lock size={12} aria-hidden="true" />Private</small>}</button></li>)}
        </ul>
      )}
    </>
  );
}
