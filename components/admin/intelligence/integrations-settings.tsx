"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CircleCheck, CircleDashed, Mail, Sparkles, TriangleAlert } from "lucide-react";
import { call } from "@/components/admin/intelligence/shared";
import { HostingIntegrations } from "@/components/admin/hosting/hosting-integrations";

export type IntelligenceStatus = {
  enabled: boolean; gmail: boolean; ai: boolean; aiMode: "live" | "mock" | "off"; emailProcessing: boolean;
  suggestions: boolean; summaries: boolean; push: boolean; send?: boolean;
  admin: boolean; missing?: string[]; migrated?: boolean | null;
};

let cached: Promise<IntelligenceStatus | null> | null = null;
let cachedAt = 0;
/** One status request per 30 s across the whole admin app. */
export function loadStatus() {
  if (!cached || Date.now() - cachedAt > 30_000) {
    cachedAt = Date.now();
    cached = call<IntelligenceStatus>("/api/admin/intelligence/status").catch(() => null);
  }
  return cached;
}

export function useIntelligenceStatus() {
  const [status, setStatus] = useState<IntelligenceStatus | null>(null);
  useEffect(() => {
    let live = true;
    loadStatus().then((s) => { if (live) setStatus(s); });
    return () => { live = false; };
  }, []);
  return status;
}

function State({ on, children }: { on: boolean; children: string }) {
  return (
    <span className={`gi-int-state ${on ? "is-on" : ""}`}>
      {on ? <CircleCheck size={14} aria-hidden="true" /> : <CircleDashed size={14} aria-hidden="true" />}{children}
    </span>
  );
}

/** Settings → Integrations: where to find the Gmail connection and Project Intelligence, and what is switched on. Admins also see demo hosting. */
export function IntegrationsSettings({ admin }: { admin: boolean }) {
  const s = useIntelligenceStatus();
  return (
    <div className="gi-int">
      <article className="ga-card gi-int-card">
        <header className="gi-int-head">
          <span className="gx-card-icon"><Mail size={17} /></span>
          <div>
            <h2>Email (Gmail)</h2>
            <p className="ga-muted ga-small">Each member connects their own Gmail with read-only access and chooses which mail GamePlan may import. Connecting shares nothing with anyone.</p>
          </div>
        </header>
        <div className="gi-int-row">
          {s ? <State on={s.gmail}>{s.gmail ? "Available to members" : "Not enabled"}</State> : <span className="ga-muted ga-small">Checking…</span>}
          <Link href="/admin/settings/email" className="ga-btn ga-btn-ghost">Open email settings <ArrowUpRight size={14} /></Link>
        </div>
      </article>

      <article className="ga-card gi-int-card">
        <header className="gi-int-head">
          <span className="gx-card-icon"><Sparkles size={17} /></span>
          <div>
            <h2>Project Intelligence</h2>
            <p className="ga-muted ga-small">Matches shared email to projects and proposes updates. Nothing changes until someone with the right access approves it.</p>
          </div>
        </header>
        {s && (
          <ul className="gi-int-flags">
            <li><State on={s.enabled}>Project Intelligence</State></li>
            <li><State on={s.gmail}>Gmail connections</State></li>
            <li><State on={s.push}>Instant sync (Pub/Sub push)</State></li>
            <li><State on={Boolean(s.send)}>Reply to website messages from Gmail</State></li>
            <li><State on={s.ai}>{s.aiMode === "mock" ? "AI analysis (test mode, no real AI)" : "AI analysis"}</State></li>
            <li><State on={s.emailProcessing}>AI may read shared email</State></li>
            <li><State on={s.suggestions}>Suggestions</State></li>
            <li><State on={s.summaries}>Summaries and digests</State></li>
          </ul>
        )}
        <div className="gi-int-row">
          {s ? <State on={s.enabled}>{s.enabled ? "On" : "Off"}</State> : <span className="ga-muted ga-small">Checking…</span>}
          <Link href="/admin/intelligence" className="ga-btn ga-btn-ghost">Open Project Intelligence <ArrowUpRight size={14} /></Link>
        </div>
        {s?.admin && (s.migrated === false || (s.missing?.length ?? 0) > 0) && (
          <div className="gi-int-setup" role="note">
            <p><TriangleAlert size={15} aria-hidden="true" /> <strong>Setup still needed</strong></p>
            {s.migrated === false && <p className="ga-small">The database tables are missing. Run <code>npm run db:migrate</code> (on a non-production branch first).</p>}
            {(s.missing?.length ?? 0) > 0 && (
              <>
                <p className="ga-small">Set these server environment variables, then restart:</p>
                <ul className="gi-int-env">{s.missing!.map((n) => <li key={n}><code>{n}</code></li>)}</ul>
              </>
            )}
            <p className="ga-small ga-muted">Step-by-step guides: <code>docs/project-intelligence/RUNBOOK.md</code>, <code>GOOGLE_SETUP.md</code> and <code>ANTHROPIC_SETUP.md</code>. Start with the AI in test mode (<code>INTELLIGENCE_AI_PROVIDER=mock</code>).</p>
          </div>
        )}
      </article>
      {admin && <HostingIntegrations />}
    </div>
  );
}
