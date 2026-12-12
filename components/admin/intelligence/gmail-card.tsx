"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { CircleCheck, CloudDownload, Link2, Link2Off, Lock, Mail, Plus, RefreshCw, Send, ShieldCheck, Square, TriangleAlert, X } from "lucide-react";
import { ago, call, ErrorNote, label, NotEnabled, OkNote, plural, Rows, send, Tag, toneOf, useApi, usePoll, when } from "@/components/admin/intelligence/shared";
import { gmailThreadId } from "@/lib/intelligence/thread-id";

type Prefs = {
  labelIds: string[]; approvedAddresses: string[]; approvedDomains: string[]; selectedThreadIds: string[];
  excludedAddresses: string[]; excludedDomains: string[]; excludedLabelIds: string[];
  historyStartDate: string; includeIncoming: boolean; includeOutgoing: boolean; allowProjectSharing: boolean; allowAiProcessing: boolean;
};
type Status = {
  available: boolean; configured: boolean; requested: boolean; push: boolean; aiAvailable: boolean; sendAvailable: boolean; sendGranted: boolean;
  connection: null | {
    status: "PENDING" | "ACTIVE" | "NEEDS_RECONNECT" | "REVOKED" | "DISCONNECTED" | "ERROR"; email: string | null; scopes: string[] | null;
    connectedAt: string | null; lastSyncAt: string | null; lastError: string | null; needsReconnect: boolean;
    backfill: { status: string | null; scanned: number | null; imported: number | null; startedAt: string | null; finishedAt: string | null };
    lastIncrementalAt: string | null; watchExpiresAt: string | null;
  };
  preferences: Prefs; projectAddresses?: string[]; hasRules: boolean; threads: Record<string, number>;
};
type GmailLabel = { id: string; name: string; type: string };

const CALLBACK_ERRORS: Record<string, string> = {
  access_denied: "Google access was not granted, so nothing was connected. You can try again whenever you like.",
  scope_missing: "Gmail read access was not ticked on Google's consent screen. Connect again and allow it.",
  invalid_state: "That connection link expired or was already used. Start the connection again.",
  state_user_mismatch: "The connection was started while signed in as someone else. Sign in as yourself and connect again.",
  token_exchange_failed: "Google did not accept the authorization. Please try again in a moment.",
  no_refresh_token: "Google did not grant offline access. Remove GamePlan from your Google account's third-party access page, then connect again.",
  not_configured: "Google sign-in is not configured for this workspace yet. Ask an administrator.",
  missing_code: "Google did not return an authorization code. Please try again.",
  google_error: "Google reported an error during sign-in. Please try again.",
  unexpected: "Something went wrong while connecting. Please try again.",
};

const SCOPE_NAMES: Record<string, string> = {
  "https://www.googleapis.com/auth/gmail.readonly": "Read Gmail (read only)",
  "https://www.googleapis.com/auth/gmail.send": "Send replies you write (only when you press Send)",
  openid: "Sign-in identity", email: "Your email address", "https://www.googleapis.com/auth/userinfo.email": "Your email address",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Chips with remove buttons plus an input that adds on Enter or comma. `read` turns one entry into its stored form, or null when it isn't valid. */
function ListEditor({ id, title, hint, values, onChange, placeholder, test, read, invalid, lower = true }: { id: string; title: string; hint: string; values: string[]; onChange: (v: string[]) => void; placeholder: string; test?: RegExp; read?: (v: string) => string | null; invalid?: string; lower?: boolean }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const add = () => {
    const raw = text.split(/[\s,;]+/).map((v) => (lower ? v.trim().toLowerCase().replace(/^@/, "") : v.trim())).filter(Boolean);
    if (!raw.length) return;
    const parsed = raw.map((v) => (read ? read(v) : test?.test(v) ? v : null));
    const badAt = parsed.findIndex((v) => v === null);
    if (badAt >= 0) return setError(`"${raw[badAt].slice(0, 60)}" ${invalid ?? "doesn't look right."}`);
    const items = parsed as string[];
    onChange([...new Set([...values, ...items])]);
    setText(""); setError("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } };
  return (
    <div className="gi-list-editor">
      <label htmlFor={id}><strong>{title}</strong><small className="ga-muted">{hint}</small></label>
      {values.length > 0 && (
        <ul className="gi-chips" aria-label={title}>
          {values.map((v) => <li key={v}><span>{v}</span><button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}><X size={12} /></button></li>)}
        </ul>
      )}
      <div className="gi-add-row">
        <input id={id} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} placeholder={placeholder} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-err` : undefined} />
        <button type="button" className="ga-btn ga-btn-ghost" onClick={add}><Plus size={14} />Add</button>
      </div>
      {error && <small id={`${id}-err`} className="ga-error">{error}</small>}
    </div>
  );
}

function Toggle({ checked, onChange, title, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; title: string; children?: ReactNode; disabled?: boolean }) {
  return (
    <label className="gi-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span><strong>{title}</strong>{children && <small className="ga-muted">{children}</small>}</span>
    </label>
  );
}

function Privacy() {
  return (
    <section className="gi-privacy" aria-label="How your mail is handled">
      <h3><ShieldCheck size={16} aria-hidden="true" />How your mail is handled</h3>
      <ul>
        <li><strong>Google shows a broad permission.</strong> The &ldquo;read Gmail&rdquo; (gmail.readonly) scope covers your whole mailbox at Google&apos;s level, but GamePlan only imports mail that matches the rules you set below. It never deletes or changes anything in Gmail.</li>
        <li><strong>Sending is always your own click.</strong> If you allow sending (gmail.send), GamePlan only sends a reply you wrote yourself on the Messages page, when you press Send. Nothing is ever sent automatically, and the AI never sends anything.</li>
        <li><strong>Nothing is imported until you add a rule.</strong> Pick a label, approved client addresses or domains, or specific threads. With no rules, nothing syncs.</li>
        <li><strong>Connecting never shares your mail.</strong> Admins and other members cannot read your mailbox or your synced mail; admins only see that a connection exists and whether it is healthy.</li>
        <li><strong>You decide what a project sees.</strong> A thread becomes visible to a project only when you share it, or when a sharing rule you created does so.</li>
      </ul>
    </section>
  );
}

/** The signed-in member's own Gmail connection and sync rules. */
export function GmailCard() {
  const { data, error, loading, off, reload } = useApi<Status>("/api/admin/intelligence/gmail");
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [ok, setOk] = useState("");
  const [draft, setDraft] = useState<Prefs | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  // Google's redirect lands here with ?connected=1 or ?error=<code>; show it once, then tidy the URL
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const code = q.get("error");
    if (!q.has("connected") && !code) return;
    const sendNote = q.get("send") === "1" ? { ok: true, text: "Sending is allowed. You can now reply from the Messages page; nothing is sent unless you press Send." }
      : q.get("send") === "0" ? { ok: false, text: "Gmail is still connected, but sending wasn't allowed. Tick the send permission on Google's screen to reply from GamePlan." } : null;
    queueMicrotask(() => setBanner(sendNote ?? (q.get("connected") === "1" ? { ok: true, text: "Gmail is connected. Add a sync rule below to start importing; nothing is imported until you do." } : { ok: false, text: CALLBACK_ERRORS[code ?? ""] ?? CALLBACK_ERRORS.unexpected })));
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const c = data?.connection ?? null;
  const running = c?.backfill.status === "RUNNING" || c?.backfill.status === "CANCEL_REQUESTED";
  usePoll(Boolean(running), 5000, reload);
  const { data: labelData, error: labelError } = useApi<{ labels: GmailLabel[] }>(c?.status === "ACTIVE" ? "/api/admin/intelligence/gmail/labels" : null);

  if (off) return <div className="ga-card"><NotEnabled /></div>;
  if (!data) return <div className="ga-card">{loading ? <Rows count={4} tall /> : <ErrorNote message={error || "Could not load your Gmail connection."} />}</div>;

  const run = async (key: string, fn: () => Promise<unknown>, success?: string) => {
    setBusy(key); setActionError(""); setOk("");
    try { await fn(); if (success) setOk(success); reload(); }
    catch (err) { setActionError((err as Error).message); }
    setBusy(null);
  };
  const connect = (withSend = false) => run(withSend ? "send" : "connect", async () => {
    const { url } = await call<{ url: string }>("/api/admin/intelligence/gmail/connect", send("POST", withSend ? { send: true } : {}));
    if (!/^https:\/\/accounts\.google\.com\//.test(url)) throw new Error("Unexpected sign-in address. Please try again.");
    window.location.assign(url);
  });
  const sync = (mode: "incremental" | "historical" | "cancel") => run(mode, () => call("/api/admin/intelligence/gmail/sync", send("POST", { mode })),
    mode === "incremental" ? "Sync queued. New matching mail appears in a minute or two." : mode === "historical" ? "Historical import started." : "Stopping the historical import…");
  const disconnect = () => run("disconnect", async () => {
    await call(`/api/admin/intelligence/gmail${deleteData ? "?deleteData=1" : ""}`, send("DELETE"));
    dialog.current?.close();
  }, deleteData ? "Disconnected, and your synced mail was deleted from GamePlan." : "Disconnected. Your synced mail stays in GamePlan until you delete it.");

  const prefs = draft ?? data.preferences;
  const set = <K extends keyof Prefs>(key: K, value: Prefs[K]) => setDraft({ ...prefs, [key]: value });
  const save = () => run("save", async () => { await call("/api/admin/intelligence/gmail", send("PATCH", prefs)); setDraft(null); }, "Sync rules saved.");
  const labels = labelData?.labels ?? [];
  const labelName = (id: string) => labels.find((l) => l.id === id)?.name ?? id;
  const toggleLabel = (key: "labelIds" | "excludedLabelIds", id: string, on: boolean) => set(key, on ? [...new Set([...prefs[key], id])] : prefs[key].filter((x) => x !== id));
  const today = new Date();
  const earliest = isoDay(new Date(today.getTime() - 365 * 86_400_000));
  const status = c?.status;
  const connected = status === "ACTIVE";
  const canReconnect = status === "NEEDS_RECONNECT" || status === "ERROR" || status === "REVOKED";
  const total = Object.values(data.threads).reduce((a, b) => a + b, 0);
  const progress = c?.backfill;

  return (
    <div className="ga-stack gi-gmail">
      {banner && <p className={banner.ok ? "ga-note gi-banner" : "ga-error gi-banner"} role="status">{banner.ok ? <CircleCheck size={16} aria-hidden="true" /> : <TriangleAlert size={16} aria-hidden="true" />}{banner.text}</p>}

      <section className="ga-card gi-connection" aria-labelledby="gmail-title">
        <header className="gi-conn-head">
          <span className="gi-conn-icon" aria-hidden="true"><Mail size={22} /></span>
          <div>
            <h2 id="gmail-title">Gmail {status && <Tag tone={toneOf(status)}>{label(status)}</Tag>}</h2>
            <p className="ga-muted ga-small">{c?.email ? <>Connected as <strong>{c.email}</strong></> : "Connect your own work mailbox so project email can be matched, summarised and turned into suggestions."}</p>
          </div>
        </header>

        {!data.available ? (
          <p className="gx-empty-line">{data.requested && !data.configured ? "Gmail connection is switched on, but Google sign-in isn't configured yet. Ask an administrator." : "Connecting Gmail is not available in this workspace yet."}</p>
        ) : <>
          {c?.lastError && <p className="ga-error ga-small" role="alert"><TriangleAlert size={14} aria-hidden="true" /> {c.lastError}</p>}
          {c && (
            <dl className="gi-facts">
              <div><dt>Connected</dt><dd>{when(c.connectedAt)}</dd></div>
              <div><dt>Last sync</dt><dd>{ago(c.lastSyncAt)}</dd></div>
              <div><dt>Updates</dt><dd>{data.push ? "Instant (push)" : "Every few minutes"}</dd></div>
              <div><dt>Synced threads</dt><dd>{total ? Object.entries(data.threads).map(([k, n]) => `${n} ${label(k)}`).join(" · ") : "None yet"}</dd></div>
              <div className="is-wide"><dt>Permissions granted</dt><dd>{c.scopes?.length ? c.scopes.map((s) => <Tag key={s}>{SCOPE_NAMES[s] ?? s}</Tag>) : "—"}</dd></div>
            </dl>
          )}
          <div className="ga-actions">
            {(!c || status === "DISCONNECTED" || status === "PENDING") && <button type="button" className="ga-btn ga-btn-primary" onClick={() => connect()} disabled={busy !== null}><Link2 size={15} />{busy === "connect" ? "Opening Google…" : "Connect Gmail"}</button>}
            {canReconnect && <button type="button" className="ga-btn ga-btn-primary" onClick={() => connect()} disabled={busy !== null}><RefreshCw size={15} />{busy === "connect" ? "Opening Google…" : "Reconnect Gmail"}</button>}
            {connected && data.sendAvailable && !data.sendGranted && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => connect(true)} disabled={busy !== null} title="Lets you send replies from the Messages page. Nothing is sent unless you press Send."><Send size={15} />{busy === "send" ? "Opening Google…" : "Allow sending replies"}</button>}
            {connected && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => sync("incremental")} disabled={busy !== null || !data.hasRules} title={data.hasRules ? undefined : "Add a sync rule first"}><RefreshCw size={15} className={busy === "incremental" ? "ga-spin" : ""} />Sync now</button>}
            {c && status !== "DISCONNECTED" && <button type="button" className="ga-btn ga-btn-danger" onClick={() => { setDeleteData(false); dialog.current?.showModal(); }} disabled={busy !== null}><Link2Off size={15} />Disconnect</button>}
          </div>
          {connected && !data.hasRules && <p className="ga-small ga-muted">Nothing is synced yet: add at least one label, client address, domain or thread below.</p>}
          <OkNote message={ok} />
          <ErrorNote message={actionError} />

          {connected && (
            <div className="gi-backfill">
              <h3><CloudDownload size={16} aria-hidden="true" />Historical import</h3>
              <p className="ga-small ga-muted">Imports matching mail back to your history start date ({prefs.historyStartDate}). New mail syncs on its own.</p>
              {progress?.status && progress.status !== "IDLE" && (
                <p className="ga-small" role="status" aria-live="polite">
                  <Tag tone={toneOf(progress.status)}>{label(progress.status)}</Tag> {plural(progress.scanned ?? 0, "message")} checked · {progress.imported ?? 0} imported
                  {progress.startedAt && <> · started {ago(progress.startedAt)}</>}{progress.finishedAt && !running && <> · finished {ago(progress.finishedAt)}</>}
                </p>
              )}
              {running && <span className="gi-progress" aria-hidden="true"><span /></span>}
              <div className="ga-actions">
                {running
                  ? <button type="button" className="ga-btn ga-btn-ghost" onClick={() => sync("cancel")} disabled={busy !== null || progress?.status === "CANCEL_REQUESTED"}><Square size={14} />{progress?.status === "CANCEL_REQUESTED" ? "Stopping…" : "Cancel import"}</button>
                  : <button type="button" className="ga-btn ga-btn-ghost" onClick={() => sync("historical")} disabled={busy !== null || !data.hasRules || Boolean(draft)} title={draft ? "Save your rule changes first" : undefined}><CloudDownload size={15} />Start historical import</button>}
              </div>
            </div>
          )}
        </>}
        <Privacy />
      </section>

      {c && data.available && (
        <section className="ga-card gi-prefs" aria-labelledby="prefs-title">
          <h2 id="prefs-title"><Lock size={16} aria-hidden="true" />Sync rules</h2>
          <p className="ga-muted ga-small">Only mail that matches at least one source below is imported. Exclusions always win, and spam, trash, drafts, promotions and social mail never sync.</p>

          <fieldset className="gi-fieldset">
            <legend>Sources</legend>
            <div className="gi-list-editor">
              <span><strong>Gmail labels</strong><small className="ga-muted">Mail you file under these labels is imported.</small></span>
              {!connected ? <p className="ga-small ga-muted">Reconnect to choose labels.</p> : labelError ? <ErrorNote message={labelError} /> : !labelData ? <Rows count={1} /> : (
                <div className="gi-label-grid" role="group" aria-label="Labels to sync">
                  {labels.filter((l) => !prefs.excludedLabelIds.includes(l.id)).map((l) => (
                    <label key={l.id} className="gi-check gi-check-inline"><input type="checkbox" checked={prefs.labelIds.includes(l.id)} onChange={(e) => toggleLabel("labelIds", l.id, e.target.checked)} />{l.type === "system" ? label(l.name) : l.name}</label>
                  ))}
                  {!labels.length && <p className="ga-small ga-muted">No labels found.</p>}
                </div>
              )}
              {prefs.labelIds.some((id) => !labels.find((l) => l.id === id)) && labelData && <p className="ga-small ga-muted">Also selected: {prefs.labelIds.filter((id) => !labels.find((l) => l.id === id)).join(", ")}</p>}
            </div>
            {(data.projectAddresses?.length ?? 0) > 0 && (
              <div className="gi-from-projects">
                <strong>From your projects</strong>
                <p className="ga-small ga-muted">Client contacts on projects you&apos;re assigned to are approved automatically, for as long as you&apos;re on the project.</p>
                <ul className="gi-chips">{data.projectAddresses!.map((a) => <li key={a}>{a}</li>)}</ul>
              </div>
            )}
            <ListEditor id="approved-addresses" title="Approved client addresses" hint="Mail from, to or copying these people is imported." values={prefs.approvedAddresses} onChange={(v) => set("approvedAddresses", v)} placeholder="client@example.com" test={EMAIL} />
            <ListEditor id="approved-domains" title="Approved client domains" hint="Everyone at these domains. Newsletters and no-reply senders are still skipped." values={prefs.approvedDomains} onChange={(v) => set("approvedDomains", v)} placeholder="example.com" test={DOMAIN} />
            <ListEditor id="selected-threads" title="Specific threads" hint="Open the thread in Gmail and paste its address (or the code at the end of it)." values={prefs.selectedThreadIds} onChange={(v) => set("selectedThreadIds", v)} placeholder="https://mail.google.com/mail/u/0/#inbox/FMfcgz…" read={gmailThreadId} invalid="isn't a Gmail thread address. Open the conversation in Gmail and copy the address from the browser's address bar." lower={false} />
          </fieldset>

          <fieldset className="gi-fieldset">
            <legend>Exclusions</legend>
            <ListEditor id="excluded-addresses" title="Never import from these addresses" hint="For example personal contacts, HR or your bank." values={prefs.excludedAddresses} onChange={(v) => set("excludedAddresses", v)} placeholder="someone@example.com" test={EMAIL} />
            <ListEditor id="excluded-domains" title="Never import from these domains" hint="Anything from these domains is skipped." values={prefs.excludedDomains} onChange={(v) => set("excludedDomains", v)} placeholder="example.com" test={DOMAIN} />
            {connected && labelData && labels.length > 0 && (
              <details className="gi-disclose">
                <summary>Excluded labels ({prefs.excludedLabelIds.length})</summary>
                <div className="gi-label-grid" role="group" aria-label="Labels to exclude">
                  {labels.map((l) => <label key={l.id} className="gi-check gi-check-inline"><input type="checkbox" checked={prefs.excludedLabelIds.includes(l.id)} onChange={(e) => toggleLabel("excludedLabelIds", l.id, e.target.checked)} />{l.type === "system" ? label(l.name) : l.name}</label>)}
                </div>
              </details>
            )}
            {(!connected || !labelData) && prefs.excludedLabelIds.length > 0 && <p className="ga-small ga-muted">Excluded labels: {prefs.excludedLabelIds.map(labelName).join(", ")}</p>}
          </fieldset>

          <fieldset className="gi-fieldset">
            <legend>Scope</legend>
            <label className="gi-field gi-field-date" htmlFor="history-start">
              <span>Import mail sent on or after</span>
              <input id="history-start" type="date" value={prefs.historyStartDate} min={earliest} max={isoDay(today)} onChange={(e) => set("historyStartDate", e.target.value)} />
              <small className="ga-muted">Default is 30 days back; at most one year.</small>
            </label>
            <Toggle checked={prefs.includeIncoming} onChange={(v) => set("includeIncoming", v)} title="Include mail you receive" />
            <Toggle checked={prefs.includeOutgoing} onChange={(v) => set("includeOutgoing", v)} title="Include mail you send" />
          </fieldset>

          <fieldset className="gi-fieldset">
            <legend>Sharing and AI</legend>
            <Toggle checked={prefs.allowProjectSharing} onChange={(v) => set("allowProjectSharing", v)} title="Allow sharing to projects">
              Lets your own auto-share rules share matching threads with the project team without asking each time. Off: nothing is shared unless you share a thread yourself.
            </Toggle>
            <Toggle checked={prefs.allowAiProcessing} onChange={(v) => set("allowAiProcessing", v)} title="Allow AI processing">
              {data.aiAvailable ? "Shared threads may be summarised and turned into suggestions for people to review. Off: no AI reads your mail." : "AI analysis of email is turned off for this workspace; this choice applies if it is turned on."}
            </Toggle>
          </fieldset>

          <div className="ga-actions gi-save">
            <button type="button" className="ga-btn ga-btn-primary" onClick={save} disabled={!draft || busy !== null}>{busy === "save" ? "Saving…" : "Save sync rules"}</button>
            {draft && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setDraft(null)} disabled={busy !== null}>Discard changes</button>}
            {draft && <span className="ga-small ga-muted">Unsaved changes</span>}
          </div>
        </section>
      )}

      <dialog ref={dialog} className="gi-dialog" aria-labelledby="disconnect-title" onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
        <h2 id="disconnect-title">Disconnect Gmail?</h2>
        <p className="ga-muted">GamePlan stops syncing and Google access is revoked. Suggestions already approved stay in your projects.</p>
        <label className="gi-check">
          <input type="checkbox" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} />
          <span><strong>Also delete synced mail</strong><small className="ga-muted">Removes every message imported from this mailbox, including threads you shared with projects, and withdraws their pending suggestions. This cannot be undone.</small></span>
        </label>
        <ErrorNote message={busy === null ? "" : actionError} />
        <div className="ga-actions">
          <button type="button" className="ga-btn ga-btn-danger" onClick={disconnect} disabled={busy !== null}><Link2Off size={15} />{busy === "disconnect" ? "Disconnecting…" : deleteData ? "Disconnect and delete" : "Disconnect"}</button>
          <button type="button" className="ga-btn ga-btn-ghost" onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </dialog>
    </div>
  );
}
