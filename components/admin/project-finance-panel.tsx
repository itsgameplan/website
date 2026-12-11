"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Check, CircleDollarSign, Repeat, Trash2, Wallet } from "lucide-react";
import { majorToMinor, minorToMajor } from "@/lib/money-input";
import { Ring, rise } from "@/components/admin/motion";
import { formatDate, formatStamp } from "@/lib/format";

type Plan = "UPFRONT" | "INSTALMENTS";
type Contract = { value_minor: string; currency: string; plan: Plan; instalments: number; start_date: string | null; collected_minor: string; monthly_minor: string; subscription_start: string | null };
type ScheduleItem = { index: number; due_on: string; amount_minor: string; paid_minor: string; state: "paid" | "partial" | "overdue" | "due" | "upcoming" };
type FinanceData = {
  today: string;
  contract: Contract | null;
  totals: { contract: string; collected: string; remaining: string; due: string; overdue: string; mrr: string };
  schedule: ScheduleItem[];
  events: { id: string; delta_minor: string; currency: string; created_at: string; recorded_by_name: string | null }[];
};

const toNumber = (minor: string | null | undefined) => Number(BigInt(minor || "0")) / 100;
const show = (minor: string | number | null | undefined, currency: string) => `${(typeof minor === "number" ? minor : toNumber(String(minor ?? 0))).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${currency}`;
const STATE_LABEL: Record<ScheduleItem["state"], string> = { paid: "Paid", partial: "Part paid", overdue: "Overdue", due: "Due today", upcoming: "Upcoming" };

async function request(path: string, init?: RequestInit) {
  const res = await fetch(path, { cache: "no-store", ...init });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Finance request failed.");
  return data as FinanceData;
}

/** A project's money, simplified: one contract (upfront or instalments) with a collected slider, and an optional subscription. */
export function ProjectFinancePanel({ id, readOnly }: { id: string; readOnly: boolean }) {
  const base = `/api/admin/projects/${id}/finance`;
  const [data, setData] = useState<FinanceData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request(base).then((v) => { if (active) setData(v); }).catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [base]);

  const send = async (init: RequestInit) => {
    setError("");
    try { setData(await request(base, init)); return true; } catch (e) { setError((e as Error).message); return false; }
  };
  const patch = (body: Record<string, unknown>) => send({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const del = (part: "contract" | "subscription") => fetch(`${base}?part=${part}`, { method: "DELETE" }).then(async (res) => { const d = await res.json(); if (!res.ok) throw new Error(d.error || "Could not delete."); setData(d); }).catch((e: Error) => setError(e.message));

  if (!data) return <section className="gp-section gx-glass"><h2>Financials</h2>{error ? <p className="ga-error" role="alert">{error}</p> : <p className="ga-muted">Loading financials…</p>}</section>;
  const currency = data.contract?.currency || "EGP";
  const hasContract = Boolean(data.contract && BigInt(data.contract.value_minor) > BigInt(0));
  const hasSubscription = Boolean(data.contract && BigInt(data.contract.monthly_minor) > BigInt(0));

  return (
    <div className="gx-pf">
      {error && <p className="ga-error" role="alert">{error}</p>}
      <ContractCard key={`c-${data.contract?.value_minor}-${data.contract?.collected_minor}-${data.contract?.plan}-${data.contract?.instalments}-${data.contract?.start_date}-${currency}`}
        data={data} currency={currency} exists={hasContract} readOnly={readOnly} onSave={patch} onDelete={() => { if (confirm("Delete this contract? Its value, plan and collected amount are cleared.")) del("contract"); }} />
      <SubscriptionCard key={`s-${data.contract?.monthly_minor}-${data.contract?.subscription_start}-${currency}`}
        data={data} currency={currency} exists={hasSubscription} readOnly={readOnly} onSave={patch} onDelete={() => { if (confirm("Delete this subscription?")) del("subscription"); }} />
      {data.events.length > 0 && (
        <section className="gx-card gx-glass gx-rise" style={rise(3)}>
          <header className="gx-card-head"><span className="gx-card-icon"><Check size={16} /></span><h2>Collection history</h2></header>
          <ul className="gx-pf-events">
            {data.events.map((e) => (
              <li key={e.id}><span className={BigInt(e.delta_minor) < BigInt(0) ? "gx-neg" : "gx-pos"}>{BigInt(e.delta_minor) < BigInt(0) ? "−" : "+"}{show(BigInt(e.delta_minor) < BigInt(0) ? (-BigInt(e.delta_minor)).toString() : e.delta_minor, e.currency)}</span><small className="ga-muted" suppressHydrationWarning>{e.recorded_by_name ? `${e.recorded_by_name} · ` : ""}{formatStamp(e.created_at)}</small></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ContractCard({ data, currency, exists, readOnly, onSave, onDelete }: { data: FinanceData; currency: string; exists: boolean; readOnly: boolean; onSave: (b: Record<string, unknown>) => Promise<boolean>; onDelete: () => void }) {
  const c = data.contract;
  const [editing, setEditing] = useState(!exists && !readOnly);
  const [value, setValue] = useState(exists ? minorToMajor(c?.value_minor) : "");
  const [cur, setCur] = useState(currency);
  const [plan, setPlan] = useState<Plan>(c?.plan ?? "UPFRONT");
  const [count, setCount] = useState(String(c?.instalments && c.instalments > 1 ? c.instalments : 3));
  const [start, setStart] = useState(c?.start_date ?? data.today);
  const [collected, setCollected] = useState(toNumber(c?.collected_minor));
  const [busy, setBusy] = useState(false);

  const total = Number(value) || 0;
  const n = plan === "INSTALMENTS" ? Math.max(1, Math.min(120, Number(count) || 1)) : 1;
  const clamped = Math.min(Math.max(0, collected), total);
  const pct = total ? Math.round((100 * clamped) / total) : 0;
  const savedCollected = toNumber(c?.collected_minor);
  const dirty = editing || Math.abs(clamped - savedCollected) > 0.004;
  const step = total > 100000 ? 100 : total > 1000 ? 10 : 1;
  const per = total / n;

  const save = async () => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = { collectedMinor: majorToMinor(clamped.toFixed(2)) };
      if (editing) Object.assign(body, { valueMinor: majorToMinor(value || "0"), currency: cur.toUpperCase(), plan, instalments: n, startDate: start || null });
      if (await onSave(body)) setEditing(false);
    } catch (e) { alert((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className="gx-card gx-glass gx-rise gx-pf-contract" style={rise(1)}>
      <header className="gx-card-head"><span className="gx-card-icon"><Wallet size={16} /></span><h2>Contract</h2>
        {exists && !readOnly && <span className="gx-push ga-actions">{!editing && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditing(true)}>Edit</button>}<button type="button" className="ga-btn ga-btn-ghost gx-danger-btn" onClick={onDelete} aria-label="Delete contract"><Trash2 size={15} /></button></span>}
      </header>

      {!exists && readOnly && <p className="gx-empty-line">No contract yet.</p>}
      {(exists || editing) && <>
        {editing && !readOnly ? (
          <div className="gx-pf-form">
            <label>Contract value<span className="gx-pf-money"><input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))} placeholder="95000" aria-label="Contract value" /><input className="gx-pf-cur" value={cur} maxLength={3} onChange={(e) => setCur(e.target.value.toUpperCase())} aria-label="Currency" /></span></label>
            <fieldset className="gx-pf-plan"><legend>Payment</legend>
              <div className="gx-seg" role="radiogroup" aria-label="Payment plan">
                <button type="button" role="radio" aria-checked={plan === "UPFRONT"} className={plan === "UPFRONT" ? "is-on" : ""} onClick={() => setPlan("UPFRONT")}>Paid upfront</button>
                <button type="button" role="radio" aria-checked={plan === "INSTALMENTS"} className={plan === "INSTALMENTS" ? "is-on" : ""} onClick={() => setPlan("INSTALMENTS")}>Instalments</button>
              </div>
            </fieldset>
            {plan === "INSTALMENTS" && <label>Number of instalments<input type="number" min={2} max={120} value={count} onChange={(e) => setCount(e.target.value)} /></label>}
            <label>{plan === "INSTALMENTS" ? "First payment" : "Due date"}<input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            {plan === "INSTALMENTS" && total > 0 && <p className="ga-muted ga-small gx-pf-hint">{n} monthly payments of about {show(per, cur)}</p>}
          </div>
        ) : (
          <div className="gx-pf-facts">
            <div><span>Value</span><strong>{show(c?.value_minor, currency)}</strong></div>
            <div><span>Payment</span><strong>{c?.plan === "INSTALMENTS" ? `${c.instalments} instalments` : "Upfront"}</strong></div>
            <div><span>{c?.plan === "INSTALMENTS" ? "First payment" : "Due"}</span><strong>{formatDate(c?.start_date)}</strong></div>
          </div>
        )}

        <div className="gx-pf-collect">
          <Ring value={total ? pct : null} size={104} stroke={9} label={`${pct}% of the contract collected`} />
          <div className="gx-pf-slider">
            <div className="gx-pf-row"><span className="ga-muted">Collected</span>
              {readOnly ? <strong>{show(clamped, currency)}</strong> : <span className="gx-pf-money gx-pf-money-sm"><input inputMode="decimal" aria-label="Collected amount" value={String(Math.round(clamped * 100) / 100)} onChange={(e) => setCollected(Number(e.target.value.replace(/[^\d.]/g, "")) || 0)} /><span>{currency}</span></span>}
            </div>
            <input type="range" className="gx-range" min={0} max={total || 0} step={step} value={clamped} disabled={readOnly || !total} onChange={(e) => setCollected(Number(e.target.value))} style={{ ["--p" as string]: `${pct}%` }} aria-label="Collected amount" />
            <div className="gx-pf-row gx-pf-quick">
              <span><span className="ga-muted">Remaining </span><strong className={total - clamped > 0 ? "gx-neg" : "gx-pos"}>{show(Math.max(0, total - clamped), currency)}</strong></span>
              {!readOnly && total > 0 && <span className="ga-actions">
                {plan === "INSTALMENTS" && clamped < total && <button type="button" className="ga-link-btn" onClick={() => setCollected(Math.min(total, (Math.floor(clamped / per + 0.0001) + 1) * per))}>+ next instalment</button>}
                {clamped < total && <button type="button" className="ga-link-btn" onClick={() => setCollected(total)}>Fully paid</button>}
              </span>}
            </div>
          </div>
        </div>

        {!readOnly && dirty && <div className="gx-pf-save"><span className="ga-muted ga-small">{exists ? "Unsaved changes" : "New contract"}</span>
          <button type="button" className="ga-btn ga-btn-ghost" onClick={() => { setEditing(!exists); setCollected(savedCollected); setValue(exists ? minorToMajor(c?.value_minor) : ""); setPlan(c?.plan ?? "UPFRONT"); setStart(c?.start_date ?? data.today); }}>Discard</button>
          <button type="button" className="ga-btn ga-btn-primary" onClick={save} disabled={busy || (editing && !(Number(value) > 0))}>{busy ? "Saving…" : exists ? "Save changes" : "Create contract"}</button>
        </div>}

        {exists && !editing && data.schedule.length > 0 && (
          <ol className="gx-pf-schedule" aria-label="Payment schedule">
            {data.schedule.map((s) => (
              <li key={s.index} className={`is-${s.state}`}>
                <span className="gx-pf-dot" aria-hidden="true" />
                <span className="gx-li-main"><strong>{data.schedule.length > 1 ? `Instalment ${s.index}` : "Payment"}</strong><small><CalendarDays size={12} /> {formatDate(s.due_on)}</small></span>
                <span className="gx-pf-amt">{show(s.amount_minor, currency)}</span>
                <span className={`gx-pf-state is-${s.state}`}>{STATE_LABEL[s.state]}</span>
              </li>
            ))}
          </ol>
        )}
      </>}
    </section>
  );
}

function SubscriptionCard({ data, currency, exists, readOnly, onSave, onDelete }: { data: FinanceData; currency: string; exists: boolean; readOnly: boolean; onSave: (b: Record<string, unknown>) => Promise<boolean>; onDelete: () => void }) {
  const c = data.contract;
  const [editing, setEditing] = useState(false);
  const [monthly, setMonthly] = useState(exists ? minorToMajor(c?.monthly_minor) : "");
  const [start, setStart] = useState(c?.subscription_start ?? data.today);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { if (await onSave({ monthlyMinor: majorToMinor(monthly || "0"), subscriptionStart: start || null, ...(c ? {} : { currency }) })) setEditing(false); }
    catch (e) { alert((e as Error).message); } finally { setBusy(false); }
  };
  const m = toNumber(c?.monthly_minor);
  const active = exists && (!c?.subscription_start || c.subscription_start <= data.today);
  return (
    <section className="gx-card gx-glass gx-rise gx-pf-sub" style={rise(2)}>
      <header className="gx-card-head"><span className="gx-card-icon"><Repeat size={16} /></span><h2>Subscription</h2>
        {exists && !readOnly && !editing && <span className="gx-push ga-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditing(true)}>Edit</button><button type="button" className="ga-btn ga-btn-ghost gx-danger-btn" onClick={onDelete} aria-label="Delete subscription"><Trash2 size={15} /></button></span>}
      </header>
      {editing ? (
        <div className="gx-pf-form">
          <label>Monthly income<span className="gx-pf-money"><input inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value.replace(/[^\d.]/g, ""))} placeholder="5000" aria-label="Monthly income" /><span className="gx-pf-cur">{currency}</span></span></label>
          <label>Starts<input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <div className="gx-pf-save"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditing(false)}>Cancel</button><button type="button" className="ga-btn ga-btn-primary" onClick={save} disabled={busy || !(Number(monthly) > 0)}>{busy ? "Saving…" : exists ? "Save" : "Add subscription"}</button></div>
        </div>
      ) : exists ? (
        <div className="gx-pf-subline">
          <div><span className="ga-muted">Expected monthly</span><strong className="gx-pf-big">{show(m, currency)}</strong></div>
          <div><span className="ga-muted">Per year</span><strong>{show(m * 12, currency)}</strong></div>
          <div><span className="ga-muted">Since</span><strong>{formatDate(c?.subscription_start)}</strong>{!active && <small className="ga-muted">starts later</small>}</div>
        </div>
      ) : readOnly ? <p className="gx-empty-line">No subscription.</p> : (
        <button type="button" className="gx-pf-add" onClick={() => setEditing(true)}><CircleDollarSign size={18} />Add a monthly subscription</button>
      )}
    </section>
  );
}
