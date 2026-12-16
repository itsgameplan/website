"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, Cloud, GitBranch, Link2, Link2Off, RefreshCw, Search, Users } from "lucide-react";
import type { HostingSettings } from "@/lib/hosting/settings";
import type { HostingStatus } from "@/lib/hosting/view";
import { formatStamp } from "@/lib/format";
import { api, jsonInit } from "@/components/admin/credentials-box";
import { StatusChip } from "@/components/admin/hosting/parts";
import { setUrlParams } from "@/components/admin/url-state";

type Word = [HostingStatus["key"], string];
type Account = { id: number; login: string };
const PATH = "/api/admin/integrations/hosting";
const SHOWN = 50;

const unset = (missing: string[], all: number): Word | null => (!missing.length ? null : missing.length >= all ? ["off", "Not configured"] : ["warn", "Configuration incomplete"]);

function githubWord({ enabled, github: g }: HostingSettings): Word {
  const before = unset(g.missing, 3);
  if (before || !enabled) return before ?? ["off", "Not configured"];
  if (!g.account) return ["off", "Not connected"];
  if (g.account.status === "REVOKED") return ["failed", "Access revoked"];
  if (g.account.status === "SUSPENDED") return ["warn", "Paused"];
  if (g.check && !g.check.ok) return ["failed", "Connection failed"];
  return ["live", g.check && g.webhook ? "Operational" : "Connected"];
}

function cloudflareWord({ enabled, cloudflare: c }: HostingSettings): Word {
  const before = unset(c.missing, 2);
  if (before || !enabled) return before ?? ["off", "Not configured"];
  if (!c.check) return ["off", "Not connected"];
  if (!c.check.ok) return ["failed", "Connection failed"];
  return c.check.access && c.check.pin ? ["live", "Operational"] : ["warn", "Configuration incomplete"];
}

/** Settings → Integrations, admins only: the GitHub account and the Cloudflare account that demos are deployed with. */
export function HostingIntegrations() {
  const [data, setData] = useState<HostingSettings | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [account, setAccount] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<{ card: "github" | "cloudflare" | ""; text: string }>({ card: "", text: "" });
  useEffect(() => {
    let live = true;
    api<HostingSettings>(PATH).then((d) => { if (live) setData(d); }).catch((e: Error) => { if (live) setError({ card: "", text: e.message }); });
    return () => { live = false; };
  }, []);

  const post = async (card: "github" | "cloudflare", action: string, more: object = {}) => {
    if (busy) return;
    setBusy(action); setError({ card: "", text: "" });
    try {
      const b = await api<HostingSettings | { accounts: Account[] }>(PATH, jsonInit("POST", { action, ...more }));
      if ("accounts" in b) { setAccounts(b.accounts); setAccount(b.accounts.length === 1 ? String(b.accounts[0].id) : ""); }
      else { setData(b); setAccounts(null); }
    } catch (e) {
      setError({ card, text: e instanceof Error ? e.message : "Could not change the integration." });
      await api<HostingSettings>(PATH).then(setData).catch(() => {}); // a failed refresh can still change the state
    }
    setBusy("");
  };
  // shown at once, and put back when the server refuses
  const allow = async (id: string, allowed: boolean) => {
    const mark = (on: boolean) => setData((d) => d && { ...d, github: { ...d.github, repositories: d.github.repositories.map((r) => (r.id === id ? { ...r, allowed: on } : r)) } as HostingSettings["github"] });
    mark(allowed); setError({ card: "", text: "" });
    try { await api(PATH, jsonInit("POST", { action: "allow", repository: id, allowed })); }
    catch (e) { mark(!allowed); setError({ card: "github", text: e instanceof Error ? e.message : "Could not change the repository." }); }
  };

  if (!data) return error.text ? <p className="ga-error" role="alert">{error.text}</p> : <p className="ga-muted" role="status">Loading the demo hosting settings…</p>;
  const { enabled, github: g, cloudflare: c } = data;
  const off = enabled ? [] : ["DEMO_HOSTING_ENABLED"];
  const usable = g.account && g.account.status !== "REVOKED";
  const githubOn = enabled && !g.missing.length;
  return (
    <>
      <Integration icon={<GitBranch size={17} />} title="GitHub" word={githubWord(data)} missing={[...off, ...g.missing]} guide="GITHUB_SETUP.md" error={error.card === "github" ? error.text : ""}
        text="Demos are deployed from the repositories you approve here. Gameplan only reads them.">
        {g.account && <p className="ga-small">Account: <strong>{g.account.login}</strong> · {g.account.allRepositories ? "all repositories" : "selected repositories"}{g.account.syncedAt && <span className="ga-muted"> · refreshed {formatStamp(g.account.syncedAt)}</span>}</p>}
        {g.account?.status === "REVOKED" && <p className="ga-small">The app was removed from GitHub. Install it again, then find the account. Demos that are online stay online.</p>}
        {g.account?.status === "SUSPENDED" && <p className="ga-small">The app is suspended in GitHub. Resume it there, then refresh.</p>}
        {g.check && !g.check.ok && g.check.message && g.account?.status === "CONNECTED" && <p className="ga-small gx-host-bad">{g.check.message}</p>}
        {githubOn && !g.webhook && <p className="ga-muted ga-small">New commits are noticed within 15 minutes. Set <code>GITHUB_APP_WEBHOOK_SECRET</code> to notice them at once.</p>}
        {githubOn && (
          <div className="ga-actions">
            {g.installUrl && <a className="ga-btn ga-btn-ghost" href={g.installUrl} target="_blank" rel="noopener noreferrer">{usable ? "Choose repositories on GitHub" : "Install on GitHub"}<ArrowUpRight size={14} aria-hidden="true" /></a>}
            {usable
              ? <>
                <button type="button" className="ga-btn ga-btn-ghost" disabled={Boolean(busy)} onClick={() => post("github", "refresh")}><RefreshCw size={14} className={busy === "refresh" ? "ga-spin" : ""} aria-hidden="true" />Refresh</button>
                <button type="button" className="ga-btn ga-btn-danger" disabled={Boolean(busy)} onClick={() => { if (window.confirm(`Disconnect ${g.account?.login}? Demos that are already online stay online and still update on every push, because Cloudflare does that itself. New demos and redeploys stop until you connect again.`)) post("github", "disconnect"); }}><Link2Off size={14} aria-hidden="true" />Disconnect</button>
              </>
              : <button type="button" className="ga-btn ga-btn-primary" disabled={Boolean(busy)} onClick={() => post("github", "accounts")}><Users size={14} aria-hidden="true" />{busy === "accounts" ? "Looking…" : "Find accounts"}</button>}
          </div>
        )}
        {!usable && accounts && (accounts.length === 0
          ? <p className="ga-muted ga-small" role="status">No account has the app yet. Install it on GitHub first, then look again.</p>
          : <form className="ga-form gx-account" onSubmit={(e) => { e.preventDefault(); post("github", "connect", { account }); }}>
            <label><span>GitHub account</span>
              <select required value={account} onChange={(e) => setAccount(e.target.value)} autoFocus>
                <option value="">Choose an account</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.login}</option>)}
              </select>
            </label>
            <button type="submit" className="ga-btn ga-btn-primary" disabled={Boolean(busy)}><Link2 size={14} aria-hidden="true" />{busy === "connect" ? "Connecting…" : "Connect"}</button>
          </form>)}
        {usable && <Repositories list={g.repositories} onAllow={allow} />}
      </Integration>

      <Integration icon={<Cloud size={17} />} title="Cloudflare" word={cloudflareWord(data)} missing={[...off, ...c.missing]} guide="CLOUDFLARE_SETUP.md" error={error.card === "cloudflare" ? error.text : ""}
        text="Builds and hosts the demos, and checks who may open a private one.">
        {c.check && (
          <ul className="gx-works">
            <Works on={c.check.pages}>Static sites</Works>
            <Works on={c.check.access}>Private demos (Cloudflare Access)</Works>
            <Works on={c.check.pin}>One-time code by email</Works>
            <Works on={c.serverApps && c.check.workers}>Server apps</Works>
          </ul>
        )}
        {c.check && !c.check.ok && c.check.message && <p className="ga-small gx-host-bad">{c.check.message}</p>}
        {c.check?.ok && !(c.check.access && c.check.pin) && <p className="ga-small">Private demos can&apos;t be deployed until Access and the one-time code both work.</p>}
        {enabled && !c.missing.length && (
          <div className="gi-int-row">
            <span className="ga-muted ga-small" role="status">{busy === "check-cloudflare" ? "Checking…" : c.check ? `Checked ${formatStamp(c.check.checkedAt)}` : "Not checked yet"}</span>
            <button type="button" className="ga-btn ga-btn-ghost" disabled={Boolean(busy)} onClick={() => post("cloudflare", "check-cloudflare")}><RefreshCw size={14} className={busy === "check-cloudflare" ? "ga-spin" : ""} aria-hidden="true" />Check connection</button>
          </div>
        )}
      </Integration>
    </>
  );
}

const Works = ({ on, children }: { on?: boolean; children: string }) => <li><StatusChip tone={on ? "live" : "off"}>{on ? "Works" : "Not ready"}</StatusChip>{children}</li>;

function Integration({ icon, title, text, word, missing, guide, error, children }: { icon: ReactNode; title: string; text: string; word: Word; missing: string[]; guide: string; error: string; children: ReactNode }) {
  return (
    <article className="ga-card gi-int-card">
      <header className="gi-int-head">
        <span className="gx-card-icon" aria-hidden="true">{icon}</span>
        <div><h2>{title} <span role="status"><StatusChip tone={word[0]}>{word[1]}</StatusChip></span></h2><p className="ga-muted ga-small">{text}</p></div>
      </header>
      {error && <p className="ga-error gx-flat" role="alert">{error}</p>}
      {missing.length > 0 && (
        <div className="gi-int-setup" role="note">
          <p className="ga-small">Set these server environment variables, then restart:</p>
          <ul className="gi-int-env">{missing.map((n) => <li key={n}><code>{n}</code>{n === "DEMO_HOSTING_ENABLED" && <> (<code>true</code>)</>}</li>)}</ul>
        </div>
      )}
      {children}
      <p className="ga-muted ga-small">Step-by-step guide: <code>docs/admin-upgrade/{guide}</code></p>
    </article>
  );
}

function Repositories({ list, onAllow }: { list: HostingSettings["github"]["repositories"]; onAllow: (id: string, allowed: boolean) => void }) {
  const search = useSearchParams().get("repository") ?? "";
  const term = search.trim().toLowerCase();
  const matches = list.filter((r) => r.name.toLowerCase().includes(term));
  if (!list.length) return <p className="gx-empty-line">The app can&apos;t see any repository yet. Choose repositories on GitHub, then refresh.</p>;
  return (
    <section className="gi-drawer-section" aria-label="Repositories approved for demos">
      <p className="ga-small">{list.filter((r) => r.allowed).length} of {list.length} approved for demos. Sales staff can only choose approved ones.</p>
      <div className="ga-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search repositories" placeholder="Search repositories" defaultValue={search} onChange={(e) => setUrlParams({ repository: e.target.value })} /></div>
      <ul className="gx-repo-list">
        {matches.slice(0, SHOWN).map((r) => {
          const facts = [r.private && "Private repository", r.archived && "Archived in GitHub", !r.available && "No longer available", r.demos > 0 && `${r.demos} demo${r.demos === 1 ? "" : "s"}`].filter(Boolean);
          return (
            <li key={r.id}>
              <label>
                <span>{r.name}{facts.length > 0 && <small>{facts.join(" · ")}</small>}</span>
                <span className="gi-check-inline"><input type="checkbox" role="switch" aria-label={`Approve ${r.name} for demos`} checked={r.allowed} disabled={!r.allowed && (!r.available || r.archived)} onChange={(e) => onAllow(r.id, e.target.checked)} />{r.allowed ? "Approved" : "Approve"}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className="ga-muted ga-small" role="status">{!matches.length ? "No repository matches this search." : matches.length > SHOWN ? `The first ${SHOWN} of ${matches.length} are shown. Search to find the others.` : ""}</p>
    </section>
  );
}
