"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Check, CircleDollarSign, Repeat, Trash2, Wallet } from "lucide-react";
import { minorToMajor, parseMoneyInput, percentOf } from "@/lib/money-input";
import { Ring, rise } from "@/components/admin/motion";
import { money } from "@/components/admin/workspace-shared";
import { SignedContractCard } from "@/components/admin/signed-contract-card";
import { ADMIN_TIME_ZONE, formatDate, formatStamp } from "@/lib/format";

type Plan = "UPFRONT" | "INSTALMENTS";
type Contract = { value_minor: string; currency: string; plan: Plan; instalments: number; start_date: string | null; collected_minor: string; monthly_minor: string; subscription_start: string | null; signature_date: string | null; document: { id: string; name: string } | null; updated_at: string };
type ScheduleItem = { index: number; due_on: string | null; amount_minor: string; paid_minor: string; state: "paid" | "partial" | "overdue" | "due" | "upcoming" | "undated" };
type FinanceData = {
  today: string;
  contract: Contract | null;
  totals: { contract: string; collected: string; remaining: string; due: string; overdue: string; mrr: string };
  schedule: ScheduleItem[];
  events: { id: string; delta_minor: string; currency: string; created_at: string; recorded_by_name: string | null }[];
};
type Save = (body: Record<string, unknown>) => Promise<boolean>;

const ZERO = BigInt(0);
const big = (v: string | null | undefined) => BigInt(v || "0");
const minBig = (a: bigint, b: bigint) => (a < b ? a : b);
const STATE_LABEL: Record<ScheduleItem["state"], string> = { paid: "Paid", partial: "Part paid", overdue: "Overdue", due: "Due today", upcoming: "Upcoming", undated: "No date" };
const AMOUNT_HINT = "Enter an amount such as 95000 or 95000.50 (at most two decimals).";

async function request(path: string, init?: RequestInit) {
  const res = await fetch(path, { cache: "no-store", ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Finance request failed.");
  return data as FinanceData;
}

/** The instalment boundaries in minor units: i equal parts, the last one takes the rounding remainder (as lib/finance.ts). */
function boundaries(total: bigint, n: number) {
  const part = total / BigInt(n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? total : part * BigInt(i + 1)));
}

/** A project's money, simplified: one contract (upfront or instalments) with a collected slider, and an optional subscription. */
export function ProjectFinancePanel({ id, readOnly }: { id: string; readOnly: boolean }) {
  const base = `/api/admin/projects/${id}/finance`;
  const [data, setData] = useState<FinanceData | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const load = () => request(base).then((v) => { setData(v); setError(""); }).catch((e: Error) => setError(e.message));
  useEffect(() => {
    let active = true;
    request(base).then((v) => { if (active) setData(v); }).catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [base]);

  /** One request at a time: while one is pending, further saves are ignored (buttons are disabled too). */
  const send = async (init: RequestInit, path: string = base) => {
    if (pending) return false;
    setError(""); setPending(true);
    try {
      setData(await request(path, init));
      setSavedAt(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: ADMIN_TIME_ZONE }));
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setPending(false); }
  };
  const patch: Save = (body) => send({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, expectedUpdatedAt: data?.contract?.updated_at ?? null }) });
  const fetchDelete = (part: "contract" | "subscription") => send({ method: "DELETE" }, `${base}?${new URLSearchParams({ part, ...(data?.contract ? { seen: data.contract.updated_at } : {}) })}`);

  if (!data) return <section className="gp-section gx-glass"><h2>Financials</h2>{error ? <p className="ga-error" role="alert">{error}</p> : <p className="ga-muted">Loading financials…</p>}</section>;
  const currency = data.contract?.currency || "EGP";
  const hasContract = Boolean(data.contract && big(data.contract.value_minor) > ZERO);
  const hasSubscription = Boolean(data.contract && big(data.contract.monthly_minor) > ZERO);
  // each card is remounted only when its own saved values change, so saving one keeps unsaved edits in the other
  const c = data.contract;
  // (no contract row yet counts as an empty one, so the first save in one card doesn't reset the others)
  const contractKey = [c?.value_minor ?? "0", currency, c?.plan ?? "UPFRONT", c?.instalments ?? 1, c?.start_date, c?.collected_minor ?? "0"].join("|");
  const subscriptionKey = [c?.monthly_minor ?? "0", currency, c?.subscription_start].join("|");
  const busy = pending || uploading; // a file on its way ends in a save, so nothing else is saved meanwhile
  const conflict = error.includes("changed by someone else");

  return (
    <div className="gx-pf" aria-busy={pending}>
      <div className="gx-pf-status" aria-live="polite">
        {error && <p className="ga-error" role="alert">{error}{conflict && <> <button type="button" className="ga-link-btn" onClick={load}>Reload the latest</button></>}</p>}
        {pending ? <span className="ga-muted ga-small">Saving…</span> : savedAt && !error ? <span className="ga-muted ga-small"><Check size={12} aria-hidden="true" /> Saved at {savedAt}</span> : null}
        {readOnly && <span className="ga-muted ga-small">View only: you can see this project&apos;s finances but not change them.</span>}
      </div>
      <ContractCard key={`c-${contractKey}`} data={data} currency={currency} exists={hasContract} readOnly={readOnly} pending={busy} onSave={patch}
        onDelete={() => { if (confirm("Delete this contract? Its value, plan, collected amount and signing date are cleared, the collected amount is reversed in the history, and the signed document is detached.")) void fetchDelete("contract"); }} />
      <SignedContractCard key={`d-${c?.signature_date ?? ""}`} projectId={id} signatureDate={c?.signature_date ?? null} document={c?.document ?? null} readOnly={readOnly} pending={busy} onUploading={setUploading} onSave={patch} />
      <SubscriptionCard key={`s-${subscriptionKey}`} data={data} currency={currency} exists={hasSubscription} readOnly={readOnly} pending={busy} onSave={patch}
        onDelete={() => { if (confirm("Delete this subscription?")) void fetchDelete("subscription"); }} />
      {data.events.length > 0 && (
        <section className="gx-card gx-glass gx-rise" style={rise(3)}>
          <header className="gx-card-head"><span className="gx-card-icon"><Check size={16} /></span><h2>Collection history</h2></header>
          <ul className="gx-pf-events">
            {data.events.map((e) => {
              const negative = big(e.delta_minor) < ZERO;
              return (
                <li key={e.id}><span className={negative ? "gx-neg" : "gx-pos"}>{negative ? "−" : "+"}{money(negative ? (-big(e.delta_minor)).toString() : e.delta_minor, e.currency)}</span><small className="ga-muted" suppressHydrationWarning>{e.recorded_by_name ? `${e.recorded_by_name} · ` : ""}{formatStamp(e.created_at)}</small></li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function ContractCard({ data, currency, exists, readOnly, pending, onSave, onDelete }: { data: FinanceData; currency: string; exists: boolean; readOnly: boolean; pending: boolean; onSave: Save; onDelete: () => void }) {
  const c = data.contract;
  const savedCollected = big(c?.collected_minor);
  const [editing, setEditing] = useState(!exists && !readOnly);
  const [value, setValue] = useState(exists ? minorToMajor(c?.value_minor) : "");
  const [cur, setCur] = useState(currency);
  const [plan, setPlan] = useState<Plan>(c?.plan ?? "UPFRONT");
  const [count, setCount] = useState(String(c?.instalments && c.instalments > 1 ? c.instalments : 3));
  const [start, setStart] = useState(c?.start_date ?? data.today);
  // the collected amount, as exact minor units; the text box shows it in whole units and is parsed back, never via a float
  const [collected, setCollected] = useState(savedCollected);
  const [collectedText, setCollectedText] = useState(minorToMajor(savedCollected.toString()));
  const [formError, setFormError] = useState("");

  const totalMinor = editing ? parseMoneyInput(value) : c?.value_minor ?? null;
  const total = totalMinor === null ? ZERO : big(totalMinor);
  const n = plan === "INSTALMENTS" ? Math.max(1, Math.min(120, Math.trunc(Number(count)) || 1)) : 1;
  const clamped = minBig(collected < ZERO ? ZERO : collected, total);
  const pct = percentOf(clamped.toString(), total.toString());
  const collectedValid = parseMoneyInput(collectedText) !== null;
  const dirty = editing || clamped !== savedCollected || !collectedValid;
  // slider step in minor units: coarse for big contracts so a drag is a few dozen stops, never below one whole unit
  const step = total > BigInt(10_000_000) ? 10_000 : total > BigInt(100_000) ? 1_000 : 100;
  const stops = boundaries(total, n);
  const nextStop = stops.find((s) => s > clamped);
  const currencyChanged = editing && exists && cur.toUpperCase() !== currency && savedCollected > ZERO;
  const loweredBelowCollected = editing && exists && total < savedCollected;

  const setCollectedMinor = (v: bigint) => { setCollected(v); setCollectedText(minorToMajor(v.toString())); setFormError(""); };

  const save = async () => {
    setFormError("");
    // an empty or unreadable box must not save the last amount that happened to parse while typing
    if (!collectedValid) { setFormError(`Collected: ${AMOUNT_HINT} Enter 0 if nothing was collected.`); return; }
    if (editing && totalMinor === null) { setFormError(AMOUNT_HINT); return; }
    if (editing && !(total > ZERO)) { setFormError("The contract value must be more than zero."); return; }
    if (editing && !/^[A-Za-z]{3}$/.test(cur)) { setFormError("Currency must be three letters, for example EGP."); return; }
    const body: Record<string, unknown> = { collectedMinor: clamped.toString() };
    if (editing) Object.assign(body, { valueMinor: totalMinor, currency: cur.toUpperCase(), plan, instalments: n, startDate: start || null });
    if (await onSave(body)) setEditing(false);
  };
  const discard = () => { setEditing(!exists); setCollectedMinor(savedCollected); setValue(exists ? minorToMajor(c?.value_minor) : ""); setCur(currency); setPlan(c?.plan ?? "UPFRONT"); setStart(c?.start_date ?? data.today); setFormError(""); };

  return (
    <section className="gx-card gx-glass gx-rise gx-pf-contract" style={rise(1)}>
      <header className="gx-card-head"><span className="gx-card-icon"><Wallet size={16} /></span><h2>Contract</h2>
        {exists && !readOnly && <span className="gx-push ga-actions">{!editing && <button type="button" className="ga-btn ga-btn-ghost" disabled={pending} onClick={() => setEditing(true)}>Edit</button>}<button type="button" className="ga-btn ga-btn-ghost gx-danger-btn" disabled={pending} onClick={onDelete} aria-label="Delete contract"><Trash2 size={15} /></button></span>}
      </header>

      {!exists && readOnly && <p className="gx-empty-line">No contract yet.</p>}
      {(exists || editing) && <>
        {editing && !readOnly ? (
          <div className="gx-pf-form">
            <label>Contract value<span className="gx-pf-money"><input inputMode="decimal" value={value} onChange={(e) => { setValue(e.target.value.replace(/[^\d.,]/g, "")); setFormError(""); }} placeholder="95000" aria-label="Contract value" aria-invalid={value !== "" && totalMinor === null} /><input className="gx-pf-cur" value={cur} maxLength={3} onChange={(e) => setCur(e.target.value.toUpperCase())} aria-label="Currency" /></span></label>
            {value !== "" && totalMinor === null && <p className="ga-error ga-small" role="alert">{AMOUNT_HINT}</p>}
            <fieldset className="gx-pf-plan"><legend>Payment</legend>
              <div className="gx-seg" role="radiogroup" aria-label="Payment plan">
                <button type="button" role="radio" aria-checked={plan === "UPFRONT"} className={plan === "UPFRONT" ? "is-on" : ""} onClick={() => setPlan("UPFRONT")}>Paid upfront</button>
                <button type="button" role="radio" aria-checked={plan === "INSTALMENTS"} className={plan === "INSTALMENTS" ? "is-on" : ""} onClick={() => setPlan("INSTALMENTS")}>Instalments</button>
              </div>
            </fieldset>
            {plan === "INSTALMENTS" && <label>Number of instalments<input type="number" min={2} max={120} value={count} onChange={(e) => setCount(e.target.value)} /></label>}
            <label>{plan === "INSTALMENTS" ? "First payment date" : "Payment due date"}<input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            {!start && <p className="ga-muted ga-small">Without a date nothing is due or overdue yet.</p>}
            {plan === "INSTALMENTS" && total > ZERO && <p className="ga-muted ga-small gx-pf-hint">{n} monthly payments of about {money((total / BigInt(n)).toString(), cur)}</p>}
            {currencyChanged && <p className="ga-muted ga-small" role="status">The {money(savedCollected.toString(), currency)} collected is reversed in {currency} and booked again in {cur.toUpperCase()}.</p>}
            {loweredBelowCollected && <p className="ga-muted ga-small" role="status">The new value is below what was collected, so the collected amount drops to the new value; that is recorded as a refund.</p>}
          </div>
        ) : (
          <div className="gx-pf-facts">
            <div><span>Value</span><strong>{money(c?.value_minor, currency)}</strong></div>
            <div><span>Payment</span><strong>{c?.plan === "INSTALMENTS" ? `${c.instalments} instalments` : "Upfront"}</strong></div>
            <div><span>{c?.plan === "INSTALMENTS" ? "First payment" : "Payment due"}</span><strong>{c?.start_date ? formatDate(c.start_date) : "No date set"}</strong></div>
          </div>
        )}

        <div className="gx-pf-collect">
          <Ring value={pct} size={104} stroke={9} label={pct === null ? "No contract value yet" : `${pct}% of the contract collected`} />
          <div className="gx-pf-slider">
            <div className="gx-pf-row"><span className="ga-muted">Collected</span>
              {readOnly ? <strong>{money(clamped.toString(), currency)}</strong> : (
                <span className="gx-pf-money gx-pf-money-sm">
                  <input inputMode="decimal" aria-label="Collected amount" aria-invalid={!collectedValid} value={collectedText} disabled={pending}
                    onChange={(e) => { const text = e.target.value.replace(/[^\d.,]/g, ""); setCollectedText(text); const minor = parseMoneyInput(text); if (minor !== null) { setCollected(big(minor)); setFormError(""); } else setFormError(text ? AMOUNT_HINT : ""); }}
                    onBlur={() => { if (parseMoneyInput(collectedText) !== null) setCollectedText(minorToMajor(clamped.toString())); }} />
                  <span>{currency}</span>
                </span>
              )}
            </div>
            {/* dragging only changes this screen; nothing is saved until "Save changes" */}
            <input type="range" className="gx-range" min={0} max={Number(total)} step={step} value={Number(clamped)} disabled={readOnly || pending || total <= ZERO}
              onChange={(e) => setCollectedMinor(BigInt(Math.round(Number(e.target.value))))} style={{ ["--p" as string]: `${pct ?? 0}%` }} aria-label="Collected amount slider" aria-valuetext={money(clamped.toString(), currency)} />
            <div className="gx-pf-row gx-pf-quick">
              <span><span className="ga-muted">Remaining </span><strong className={total - clamped > ZERO ? "gx-neg" : "gx-pos"}>{money((total - clamped).toString(), currency)}</strong></span>
              {!readOnly && total > ZERO && <span className="ga-actions">
                {plan === "INSTALMENTS" && nextStop !== undefined && clamped < total && <button type="button" className="ga-link-btn" disabled={pending} onClick={() => setCollectedMinor(nextStop)}>+ next instalment</button>}
                {clamped < total && <button type="button" className="ga-link-btn" disabled={pending} onClick={() => setCollectedMinor(total)}>Mark as fully paid</button>}
              </span>}
            </div>
          </div>
        </div>
        {formError && <p className="ga-error ga-small" role="alert">{formError}</p>}

        {!readOnly && dirty && <div className="gx-pf-save"><span className="ga-muted ga-small">{pending ? "Saving…" : exists ? "Unsaved changes" : "New contract"}</span>
          <button type="button" className="ga-btn ga-btn-ghost" disabled={pending} onClick={discard}>Discard</button>
          <button type="button" className="ga-btn ga-btn-primary" onClick={save} disabled={pending || (editing && !(total > ZERO))}>{pending ? "Saving…" : exists ? "Save changes" : "Create contract"}</button>
        </div>}

        {exists && !editing && data.schedule.length > 0 && (
          <ol className="gx-pf-schedule" aria-label="Payment schedule">
            {data.schedule.map((s) => (
              <li key={s.index} className={`is-${s.state}`}>
                <span className="gx-pf-dot" aria-hidden="true" />
                <span className="gx-li-main"><strong>{data.schedule.length > 1 ? `Instalment ${s.index}` : "Payment"}</strong><small><CalendarDays size={12} /> {s.due_on ? formatDate(s.due_on) : "No date"}</small></span>
                <span className="gx-pf-amt">{money(s.amount_minor, currency)}</span>
                <span className={`gx-pf-state is-${s.state}`}>{STATE_LABEL[s.state]}</span>
              </li>
            ))}
          </ol>
        )}
      </>}
    </section>
  );
}

function SubscriptionCard({ data, currency, exists, readOnly, pending, onSave, onDelete }: { data: FinanceData; currency: string; exists: boolean; readOnly: boolean; pending: boolean; onSave: Save; onDelete: () => void }) {
  const c = data.contract;
  const [editing, setEditing] = useState(false);
  const [monthly, setMonthly] = useState(exists ? minorToMajor(c?.monthly_minor) : "");
  const [start, setStart] = useState(c?.subscription_start ?? data.today);
  const [formError, setFormError] = useState("");
  const monthlyMinor = parseMoneyInput(monthly);
  const save = async () => {
    if (monthlyMinor === null || big(monthlyMinor) <= ZERO) { setFormError(AMOUNT_HINT); return; }
    setFormError("");
    if (await onSave({ monthlyMinor, subscriptionStart: start || null, ...(c ? {} : { currency }) })) setEditing(false);
  };
  const active = exists && (!c?.subscription_start || c.subscription_start <= data.today);
  return (
    <section className="gx-card gx-glass gx-rise gx-pf-sub" style={rise(2)}>
      <header className="gx-card-head"><span className="gx-card-icon"><Repeat size={16} /></span><h2>Subscription</h2>
        {exists && !readOnly && !editing && <span className="gx-push ga-actions"><button type="button" className="ga-btn ga-btn-ghost" disabled={pending} onClick={() => setEditing(true)}>Edit</button><button type="button" className="ga-btn ga-btn-ghost gx-danger-btn" disabled={pending} onClick={onDelete} aria-label="Delete subscription"><Trash2 size={15} /></button></span>}
      </header>
      {editing ? (
        <div className="gx-pf-form">
          <label>Monthly income<span className="gx-pf-money"><input inputMode="decimal" value={monthly} onChange={(e) => { setMonthly(e.target.value.replace(/[^\d.,]/g, "")); setFormError(""); }} placeholder="5000" aria-label="Monthly income" aria-invalid={monthly !== "" && monthlyMinor === null} /><span className="gx-pf-cur">{currency}</span></span></label>
          <label>Starts<input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
          {formError && <p className="ga-error ga-small" role="alert">{formError}</p>}
          <div className="gx-pf-save"><button type="button" className="ga-btn ga-btn-ghost" disabled={pending} onClick={() => setEditing(false)}>Cancel</button><button type="button" className="ga-btn ga-btn-primary" onClick={save} disabled={pending || monthlyMinor === null || big(monthlyMinor) <= ZERO}>{pending ? "Saving…" : exists ? "Save" : "Add subscription"}</button></div>
        </div>
      ) : exists ? (
        <div className="gx-pf-subline">
          <div><span className="ga-muted">Expected monthly</span><strong className="gx-pf-big">{money(c?.monthly_minor, currency)}</strong></div>
          <div><span className="ga-muted">Per year</span><strong>{money((big(c?.monthly_minor) * BigInt(12)).toString(), currency)}</strong></div>
          <div><span className="ga-muted">Since</span><strong>{formatDate(c?.subscription_start)}</strong>{!active && <small className="ga-muted">starts later</small>}</div>
        </div>
      ) : readOnly ? <p className="gx-empty-line">No subscription.</p> : (
        <button type="button" className="gx-pf-add" onClick={() => setEditing(true)}><CircleDollarSign size={18} />Add a monthly subscription</button>
      )}
    </section>
  );
}

