"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, AtSign, Clock3, FileText, Mail, Radar, RefreshCw, Settings2, Sparkles, Trash2 } from "lucide-react";
import { ago, call, Empty, ErrorNote, label, NotEnabled, OkNote, Rows, send, Tag, useApi, when } from "@/components/admin/intelligence/shared";
import { ThreadDrawer } from "@/components/admin/intelligence/thread-drawer";
import { AutomationCard } from "@/components/admin/intelligence/automation-card";
import { SuggestionList } from "@/components/admin/intelligence/suggestion-card";

type Comms = {
  canEdit: boolean; canSeeFinance: boolean; threadTotal: number;
  threads: { id: string; subject: string; message_count: number; last_message_at: string | null; source: string; decided_at: string | null; shared_by: string; snippet: string | null; last_direction: string | null }[];
  summaries: { summary: string; categories: string[] | null; at: string | null; model: string; threadId: string; subject: string }[];
  suggestionCounts: Record<string, number>;
  tracked: { id: string; kind: "ADDRESS" | "DOMAIN"; value: string; name: string | null; threads: number }[];
};
type Matching = {
  canEdit: boolean;
  contacts: { id: string; kind: "ADDRESS" | "DOMAIN"; value: string; name: string | null; company: string | null }[];
  rules: { id: string; kind: string; value: string; auto_share: boolean; personal: boolean }[];
};

const RULE_HELP: Record<string, string> = {
  REFERENCE: "A project code or reference that appears in subjects, e.g. GP-1042",
  LABEL: "A Gmail label name you file this project's mail under",
  ALIAS: "Another name the client uses for this project",
  KEYWORD: "A distinctive word or phrase (weaker evidence)",
};

/**
 * Project "Communications" tab: shared email threads, the latest AI summary with its sources, and the
 * project's matching settings. Only threads a mailbox owner shared with this project appear here.
 */
export function CommunicationsTab({ projectId }: { projectId: string }) {
  const [limit, setLimit] = useState(50);
  const { data, error, loading, off, reload } = useApi<Comms>(`/api/admin/intelligence/projects/${projectId}?threads=${limit}`);
  const [thread, setThread] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  if (off) return <div className="gp-section gx-glass"><NotEnabled /></div>;
  if (!data) return <div className="gp-section gx-glass">{loading ? <Rows count={4} tall /> : <ErrorNote message={error || "Communications are unavailable."} />}</div>;

  const latest = data.summaries[0];
  const pending = data.suggestionCounts.PENDING ?? 0;
  const applied = data.suggestionCounts.APPLIED ?? 0;
  const reanalyse = async () => {
    setBusy(true); setNote(""); setActionError("");
    try { const r = await call<{ queued: number }>(`/api/admin/intelligence/projects/${projectId}`, send("POST")); setNote(r.queued ? `Queued ${r.queued} thread${r.queued === 1 ? "" : "s"} for analysis. Unchanged threads are skipped.` : "There are no shared threads to analyse."); }
    catch (err) { setActionError((err as Error).message); }
    setBusy(false);
  };

  return (
    <div className="gi-comms">
      <div className="gi-stats">
        <div className="gi-stat"><Mail size={16} aria-hidden="true" /><strong>{data.threadTotal}</strong><span>shared threads</span></div>
        <div className="gi-stat"><Sparkles size={16} aria-hidden="true" /><strong>{pending}</strong><span>suggestions to review</span></div>
        <div className="gi-stat"><FileText size={16} aria-hidden="true" /><strong>{applied}</strong><span>applied from messages</span></div>
        <div className="gi-stat"><Clock3 size={16} aria-hidden="true" /><strong className="gi-stat-text">{ago(data.threads[0]?.last_message_at)}</strong><span>latest message</span></div>
      </div>
      <OkNote message={note} />
      <ErrorNote message={actionError || error} />

      <AutomationCard projectId={projectId} />

      <TrackedEmail projectId={projectId} tracked={data.tracked ?? []} canEdit={data.canEdit} onChanged={reload} />

      <section className="gp-section gx-glass gi-section">
        <header className="gx-card-head">
          <span className="gx-card-icon"><Sparkles size={16} /></span><h2>Latest AI summary</h2>
          {data.canEdit && <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn gx-push" onClick={reanalyse} disabled={busy}><RefreshCw size={13} className={busy ? "ga-spin" : ""} />Re-run analysis</button>}
        </header>
        {latest ? (
          <div className="gi-summary">
            <p className="gi-ai-label"><Sparkles size={13} aria-hidden="true" />AI-written summary · check the source before relying on it</p>
            <p className="gi-summary-text">{latest.summary}</p>
            <p className="ga-small ga-muted">
              {when(latest.at)} · source: <button type="button" className="ga-link-btn gi-inline-link" onClick={() => setThread(latest.threadId)}>{latest.subject || "(no subject)"}</button>
            </p>
            {!!latest.categories?.length && <span className="gi-tags">{latest.categories.map((c) => <Tag key={c}>{label(c)}</Tag>)}</span>}
            {data.summaries.length > 1 && (
              <details className="gi-disclose">
                <summary>Earlier summaries ({data.summaries.length - 1})</summary>
                <ul className="gi-summaries">
                  {data.summaries.slice(1).map((s, i) => (
                    <li key={`${s.threadId}-${i}`}><p>{s.summary}</p><small className="ga-muted">{when(s.at)} · <button type="button" className="ga-link-btn gi-inline-link" onClick={() => setThread(s.threadId)}>{s.subject || "(no subject)"}</button></small></li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ) : <p className="gx-empty-line">No summary yet. Summaries appear after shared threads are analysed.</p>}
      </section>

      <section className="gp-section gx-glass gi-section">
        <header className="gx-card-head"><span className="gx-card-icon"><Mail size={16} /></span><h2>Shared email</h2><span className="gx-count-pill gx-push">{data.threadTotal}</span></header>
        {data.threads.length ? (<>
          <ol className="gi-timeline">
            {data.threads.map((t) => (
              <li key={t.id}>
                <button type="button" className="gi-thread-row" onClick={() => setThread(t.id)} aria-label={`Open thread ${t.subject || "(no subject)"}`}>
                  <span className="gi-dir" aria-hidden="true">{t.last_direction === "OUTBOUND" ? <ArrowUpRight size={14} /> : <ArrowDownLeft size={14} />}</span>
                  <span className="gi-thread-main">
                    <strong>{t.subject || "(no subject)"}</strong>
                    {t.snippet && <small className="ga-muted">{t.snippet}</small>}
                    <small className="ga-muted">{t.message_count} {t.message_count === 1 ? "message" : "messages"} · shared by {t.shared_by}{t.source === "RULE" ? " (sharing rule)" : ""}</small>
                  </span>
                  <time className="ga-small ga-muted" dateTime={t.last_message_at ?? undefined}>{ago(t.last_message_at)}</time>
                </button>
              </li>
            ))}
          </ol>
          {data.threads.length < data.threadTotal && limit < 1000 && <button type="button" className="ga-btn ga-btn-ghost" disabled={loading} onClick={() => setLimit(limit + 100)}>{loading ? "Loading…" : `Show more (${data.threadTotal - data.threads.length} older)`}</button>}
        </>) : (
          <Empty icon={<Mail size={26} aria-hidden="true" />}>
            No email is shared with this project yet. Team members connect their own Gmail in <Link href="/admin/settings/email">Email settings</Link> and choose which threads to share.
          </Empty>
        )}
      </section>

      <MatchingSettings projectId={projectId} />
      <ThreadDrawer threadId={thread} onClose={() => setThread(null)} onChanged={reload} projectId={projectId} canEdit={data.canEdit} />
    </div>
  );
}

/**
 * Tracked email: addresses and domains whose mail belongs to this project. Every thread with one of them, in the
 * mailbox of the person who added it, is filed here, shown under Shared email and analysed by the AI.
 */
function TrackedEmail({ projectId, tracked, canEdit, onChanged }: { projectId: string; tracked: Comms["tracked"]; canEdit: boolean; onChanged: () => void }) {
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const [busy, setBusy] = useState(false);
  const write = async (body: Record<string, unknown>, ok: (r: { rematched?: number; syncing?: boolean }) => string) => {
    setBusy(true); setMsg({ ok: "", err: "" });
    try {
      const r = await call<{ rematched?: number; syncing?: boolean }>(`/api/admin/intelligence/projects/${projectId}/matching`, send("PATCH", body));
      setMsg({ ok: ok(r), err: "" }); onChanged();
      // filing runs in the background: show what it found shortly after
      window.setTimeout(onChanged, 5000);
      return true;
    } catch (err) { setMsg({ ok: "", err: (err as Error).message }); return false; }
    finally { setBusy(false); }
  };
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, value = String(new FormData(form).get("value") ?? "").trim();
    if (await write({ value }, (r) => `Tracking ${value}. ${r.rematched ? `${r.rematched} existing thread${r.rematched === 1 ? " is" : "s are"} being filed here now` : "New mail will be filed here as it arrives"}${r.syncing ? ", and your Gmail is being checked for earlier mail" : ""}.`)) form.reset();
  };
  return (
    <section className="gp-section gx-glass gi-section">
      <header className="gx-card-head"><span className="gx-card-icon"><Radar size={16} /></span><h2>Tracked email</h2><span className="gx-count-pill gx-push">{tracked.length}</span></header>
      <p className="ga-small ga-muted gi-lead">Add a client&apos;s email address or domain. All mail with them, from the Gmail of the person who added it, is filed under this project, shown below and read by the AI for summaries and suggestions.</p>
      <OkNote message={msg.ok} />
      <ErrorNote message={msg.err} />
      {tracked.length ? (
        <ul className="gi-chiplist">
          {tracked.map((t) => (
            <li key={t.id}><AtSign size={13} aria-hidden="true" /><span>{t.value}{t.name ? <small className="ga-muted"> · {t.name}</small> : null}</span>
              <Tag tone={t.threads ? "green" : "muted"}>{t.threads} {t.threads === 1 ? "thread" : "threads"}</Tag>
              {canEdit && <button type="button" className="ga-icon-btn ga-icon-danger" aria-label={`Stop tracking ${t.value}`} disabled={busy} onClick={() => write({ id: t.id, track: false }, () => `Stopped tracking ${t.value}. Threads already filed stay on the project.`)}><Trash2 size={13} /></button>}
            </li>
          ))}
        </ul>
      ) : <p className="gx-empty-line">Nothing is tracked yet.</p>}
      {canEdit && (
        <form className="gi-mini-form" onSubmit={add}>
          <input name="value" aria-label="Email address or domain to track" placeholder="client@example.com or example.com" required maxLength={320} />
          <button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Adding…" : "Track email"}</button>
        </form>
      )}
    </section>
  );
}

/** Project-filtered suggestions for the project's "Intelligence" tab. */
export function ProjectIntelligenceTab({ projectId }: { projectId: string }) {
  const [view, setView] = useState<"pending" | "automatic" | "all">("pending");
  return (
    <div className="gp-section gx-glass gi-section">
      <header className="gx-card-head">
        <span className="gx-card-icon"><Sparkles size={16} /></span><h2>AI suggestions</h2>
        <span className="ga-tabs gx-push" role="group" aria-label="Show">
          <button type="button" className={`ga-tab ${view === "pending" ? "is-on" : ""}`} aria-pressed={view === "pending"} onClick={() => setView("pending")}>Pending</button>
          <button type="button" className={`ga-tab ${view === "automatic" ? "is-on" : ""}`} aria-pressed={view === "automatic"} onClick={() => setView("automatic")}>Done by AI</button>
          <button type="button" className={`ga-tab ${view === "all" ? "is-on" : ""}`} aria-pressed={view === "all"} onClick={() => setView("all")}>All</button>
        </span>
      </header>
      <p className="ga-small ga-muted gi-lead">Drafted from messages shared with this project. Everything under Pending waits for a person; &ldquo;Done by AI&rdquo; lists what the AI did under this project&apos;s automation settings.</p>
      <SuggestionList view={view} projectId={projectId} />
    </div>
  );
}

/**
 * Client contacts (addresses, domains: editors) and matching rules (reference, label, alias, keyword).
 * Shared rules need project edit access; anyone on the project may add personal rules that only affect their own mail.
 */
export function MatchingSettings({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const { data, error, reload } = useApi<Matching>(open ? `/api/admin/intelligence/projects/${projectId}/matching` : null);
  const [msg, setMsg] = useState({ ok: "", err: "" });

  const write = async (method: "POST" | "DELETE", body: Record<string, unknown>, ok: string) => {
    setMsg({ ok: "", err: "" });
    try { await call(`/api/admin/intelligence/projects/${projectId}/matching`, send(method, body)); setMsg({ ok, err: "" }); reload(); return true; }
    catch (err) { setMsg({ ok: "", err: (err as Error).message }); return false; }
  };
  const addContact = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    if (await write("POST", { kind: f.get("kind"), value: f.get("value"), name: f.get("name"), company: f.get("company") }, "Contact added.")) form.reset();
  };
  const addRule = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    const personal = !data?.canEdit || f.get("personal") === "on";
    if (await write("POST", { kind: f.get("kind"), value: f.get("value"), personal, autoShare: personal && f.get("autoShare") === "on" }, "Rule added.")) form.reset();
  };

  return (
    <details className="gp-section gx-glass gi-section gi-matching" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="gx-card-head"><span className="gx-card-icon"><Settings2 size={16} /></span><h2>Email matching</h2><span className="ga-small ga-muted gx-push">How mail is recognised as this project&apos;s</span></summary>
      {!data ? (error ? <ErrorNote message={error} /> : <Rows count={2} />) : <>
        <OkNote message={msg.ok} />
        <ErrorNote message={msg.err} />
        <div className="gi-two">
          <div>
            <h3>Client contacts</h3>
            <p className="ga-small ga-muted">Mail from or to these addresses and domains points to this project.</p>
            {data.contacts.length ? (
              <ul className="gi-chiplist">
                {data.contacts.map((c) => (
                  <li key={c.id}><AtSign size={13} aria-hidden="true" /><span>{c.value}{c.name ? <small className="ga-muted"> · {c.name}</small> : null}{c.company ? <small className="ga-muted"> · {c.company}</small> : null}</span>
                    {data.canEdit && <button type="button" className="ga-icon-btn ga-icon-danger" aria-label={`Remove ${c.value}`} onClick={() => write("DELETE", { type: "contact", id: c.id }, "Contact removed.")}><Trash2 size={13} /></button>}
                  </li>
                ))}
              </ul>
            ) : <p className="gx-empty-line">No client contacts yet.</p>}
            {data.canEdit && (
              <form className="gi-mini-form" onSubmit={addContact}>
                <select name="kind" aria-label="Contact type" defaultValue="ADDRESS"><option value="ADDRESS">Email address</option><option value="DOMAIN">Domain</option></select>
                <input name="value" aria-label="Address or domain" placeholder="client@example.com or example.com" required maxLength={320} />
                <input name="name" aria-label="Contact name (optional)" placeholder="Name (optional)" maxLength={160} />
                <input name="company" aria-label="Company (optional)" placeholder="Company (optional)" maxLength={160} />
                <button className="ga-btn ga-btn-ghost">Add contact</button>
              </form>
            )}
          </div>
          <div>
            <h3>Matching rules</h3>
            <p className="ga-small ga-muted">Shared rules apply to everyone&apos;s mail; personal rules only to yours. A rule never shares mail by itself unless it is your own rule with &ldquo;share automatically&rdquo; on.</p>
            {data.rules.length ? (
              <ul className="gi-chiplist">
                {data.rules.map((r) => (
                  <li key={r.id}><Tag tone="violet">{label(r.kind)}</Tag><span>{r.value}</span>{r.personal ? <Tag>personal</Tag> : <Tag tone="blue">shared</Tag>}{r.auto_share && <Tag tone="amber">shares automatically</Tag>}
                    {(r.personal || data.canEdit) && <button type="button" className="ga-icon-btn ga-icon-danger" aria-label={`Remove rule ${r.value}`} onClick={() => write("DELETE", { type: "rule", id: r.id }, "Rule removed.")}><Trash2 size={13} /></button>}
                  </li>
                ))}
              </ul>
            ) : <p className="gx-empty-line">No rules yet.</p>}
            <form className="gi-mini-form" onSubmit={addRule}>
              <select name="kind" aria-label="Rule type" defaultValue="REFERENCE">{Object.keys(RULE_HELP).map((k) => <option key={k} value={k} title={RULE_HELP[k]}>{label(k)}</option>)}</select>
              <input name="value" aria-label="Rule value" placeholder="e.g. GP-1042" required minLength={3} maxLength={120} />
              {data.canEdit && <label className="gi-check gi-check-inline"><input type="checkbox" name="personal" />Only for my mail</label>}
              <label className="gi-check gi-check-inline"><input type="checkbox" name="autoShare" />Share matching threads automatically (personal rules only)</label>
              <button className="ga-btn ga-btn-ghost">Add rule</button>
            </form>
          </div>
        </div>
      </>}
    </details>
  );
}
