"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { majorToMinor, minorToMajor } from "@/lib/money-input";

type Row = Record<string, unknown>;
type FinanceData = {
  contract: Row | null;
  fees: Row[];
  charges: Row[];
  payments: Row[];
  summary: Row | null;
  contractDiscrepancyMinor: string | null;
};

const asText = (value: unknown) => String(value ?? "");
const dateValue = (value: unknown) => asText(value).slice(0, 10);
const money = (value: unknown, currency: string) => `${minorToMajor(value)} ${currency}`;
const noStore = { cache: "no-store" as const };

async function request(path: string, method?: string, body?: Row) {
  const response = await fetch(path, method ? { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : noStore);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Finance request failed.");
  return result;
}

export function ProjectFinancePanel({ id, readOnly }: { id: string; readOnly: boolean }) {
  const base = `/api/admin/projects/${id}/finance`;
  const [data, setData] = useState<FinanceData | null>(null);
  const [error, setError] = useState("");
  const [editingFee, setEditingFee] = useState<string | null>(null);
  const [editingCharge, setEditingCharge] = useState<string | null>(null);
  const reload = useCallback(async () => { try { setData(await request(base)); setError(""); } catch (cause) { setError((cause as Error).message); } }, [base]);
  useEffect(() => { let active = true; request(base).then((value) => { if (active) setData(value); }).catch((cause) => { if (active) setError((cause as Error).message); }); return () => { active = false; }; }, [base]);
  const save = async (path: string, method: string, body: Row) => {
    try { await request(path, method, body); await reload(); return true; }
    catch (cause) { setError((cause as Error).message); return false; }
  };
  const currency = asText(data?.summary?.currency || data?.contract?.currency || "EGP");

  return <section className="gp-section">
    <h2>Financials</h2>
    {error && <p className="ga-error" role="alert">{error}</p>}
    {!data ? <p className="ga-muted">Loading financials…</p> : <>
      <div className="gp-stats">
        <article><span>Contract value</span><strong>{money(data.summary?.contract_minor, currency)}</strong></article>
        <article><span>Collected</span><strong>{money(data.summary?.collected_minor, currency)}</strong></article>
        <article><span>Outstanding</span><strong>{money(data.summary?.outstanding_minor, currency)}</strong></article>
        <article><span>Monthly recurring</span><strong>{money(data.summary?.mrr_minor, currency)}</strong></article>
      </div>
      {data.contractDiscrepancyMinor && data.contractDiscrepancyMinor !== "0" && <p className="ga-muted">Contract differs from active one-time fees by {money(data.contractDiscrepancyMinor, currency)}.</p>}

      <h3>Contract</h3>
      {readOnly ? <p>{money(data.contract?.value_minor, currency)}</p> : <form className="gp-inline" onSubmit={async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        try { await save(`${base}/contract`, "PATCH", { valueMinor: majorToMinor(asText(fields.amount)), currency: asText(fields.currency).toUpperCase(), signedAt: fields.signedAt || null, notes: fields.notes || null }); }
        catch (cause) { setError((cause as Error).message); }
      }}>
        <label>Value ({currency})<input name="amount" type="text" inputMode="decimal" defaultValue={minorToMajor(data.contract?.value_minor)} required /></label>
        <label>Currency<input name="currency" defaultValue={currency} maxLength={3} pattern="[A-Za-z]{3}" required /></label>
        <label>Signed date<input name="signedAt" type="date" defaultValue={dateValue(data.contract?.signed_at)} /></label>
        <button className="ga-btn ga-btn-primary">{data.contract ? "Save contract changes" : "Set contract"}</button>
      </form>}

      <h3>Fees</h3>
      {data.fees.length ? data.fees.map((fee) => <article className="gp-card" key={asText(fee.id)}>
        <div className="gp-inline"><strong>{asText(fee.label)}</strong><span className="ga-muted">{asText(fee.type).replaceAll("_", " ")}</span><strong>{money(fee.amount_minor, currency)}</strong>
          {readOnly ? <span>{asText(fee.state)}</span> : <><select aria-label={`State for ${asText(fee.label)}`} value={asText(fee.state)} onChange={(event) => void save(base, "POST", { action: "fee-state", feeId: fee.id, state: event.target.value })}><option>PLANNED</option><option>ACTIVE</option><option>TRIGGERED</option><option>WAIVED</option><option>CANCELLED</option></select><button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditingFee(editingFee === asText(fee.id) ? null : asText(fee.id))}>Edit</button></>}
        </div>
        {editingFee === asText(fee.id) && !readOnly && <form className="gp-inline" onSubmit={async (event: FormEvent<HTMLFormElement>) => {
          event.preventDefault(); const fields = Object.fromEntries(new FormData(event.currentTarget));
          try { if (await save(`${base}/fees/${fee.id}`, "PATCH", { label: fields.label, amountMinor: majorToMinor(asText(fields.amount)), effectiveAt: fields.effectiveAt || null, dueAt: fields.dueAt || null })) setEditingFee(null); }
          catch (cause) { setError((cause as Error).message); }
        }}>
          <label>Label<input name="label" defaultValue={asText(fee.label)} required /></label>
          <label>Amount ({currency})<input name="amount" type="text" inputMode="decimal" defaultValue={minorToMajor(fee.amount_minor)} required /></label>
          {fee.type === "MONTHLY_RECURRING" && <label>Starts<input name="effectiveAt" type="date" defaultValue={dateValue(fee.effective_at)} required /></label>}
          {fee.type !== "MONTHLY_RECURRING" && <label>Due date<input name="dueAt" type="date" defaultValue={dateValue(fee.due_at)} /></label>}
          <button className="ga-btn ga-btn-primary">Save fee</button>
        </form>}
      </article>) : <p className="ga-muted">No fees yet.</p>}
      {!readOnly && <form className="gp-inline" onSubmit={async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault(); const form = event.currentTarget; const fields = Object.fromEntries(new FormData(form));
        try { if (await save(base, "POST", { action: "fee", type: fields.type, label: fields.label, amountMinor: majorToMinor(asText(fields.amount)), state: fields.state, effectiveAt: fields.effectiveAt || null, dueAt: fields.dueAt || null })) form.reset(); }
        catch (cause) { setError((cause as Error).message); }
      }}>
        <select name="type" aria-label="Fee type">{["DEVELOPMENT", "MONTHLY_RECURRING", "BONUS", "CANCELLATION", "ADDITIONAL"].map((type) => <option key={type}>{type}</option>)}</select>
        <input name="label" aria-label="Fee label" placeholder="Fee label" required />
        <input name="amount" aria-label={`Fee amount in ${currency}`} placeholder={`Amount (${currency})`} type="text" inputMode="decimal" required />
        <select name="state" aria-label="Fee state"><option>PLANNED</option><option>ACTIVE</option><option>TRIGGERED</option></select>
        <label>Starts<input name="effectiveAt" type="date" /></label><label>Due<input name="dueAt" type="date" /></label>
        <button className="ga-btn ga-btn-primary">Add fee</button>
      </form>}
      {!readOnly && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => void save(base, "POST", { action: "generate-recurring" })}>Generate due recurring charges</button>}

      <h3>Charges</h3>
      {data.charges.map((charge) => <article className="gp-card" key={asText(charge.id)}>
        <div className="gp-inline"><strong>{asText(charge.label)}</strong><span>Due {dateValue(charge.due_at)}</span><span>{asText(charge.status)}</span><strong>{money(charge.amount_minor, currency)}</strong>
          {!readOnly && !charge.fee_id && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditingCharge(editingCharge === asText(charge.id) ? null : asText(charge.id))}>Edit</button>}
        </div>
        {editingCharge === asText(charge.id) && !readOnly && <form className="gp-inline" onSubmit={async (event: FormEvent<HTMLFormElement>) => {
          event.preventDefault(); const fields = Object.fromEntries(new FormData(event.currentTarget));
          try { if (await save(`${base}/charges/${charge.id}`, "PATCH", { label: fields.label, amountMinor: majorToMinor(asText(fields.amount)), dueAt: fields.dueAt })) setEditingCharge(null); }
          catch (cause) { setError((cause as Error).message); }
        }}><label>Label<input name="label" defaultValue={asText(charge.label)} required /></label><label>Amount ({currency})<input name="amount" type="text" inputMode="decimal" defaultValue={minorToMajor(charge.amount_minor)} required /></label><label>Due<input name="dueAt" type="date" defaultValue={dateValue(charge.due_at)} required /></label><button className="ga-btn ga-btn-primary">Save charge</button></form>}
        {!readOnly && charge.status !== "VOID" && <form className="gp-inline" onSubmit={async (event: FormEvent<HTMLFormElement>) => {
          event.preventDefault(); const form = event.currentTarget; const amount = asText(new FormData(form).get("amount"));
          try { if (await save(base, "POST", { action: "payment", chargeId: charge.id, amountMinor: majorToMinor(amount) })) form.reset(); }
          catch (cause) { setError((cause as Error).message); }
        }}><input name="amount" aria-label={`Payment amount in ${currency}`} placeholder={`Payment (${currency})`} inputMode="decimal" required /><button className="ga-btn ga-btn-primary">Record payment</button></form>}
      </article>)}
      {!readOnly && <form className="gp-inline" onSubmit={async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault(); const form = event.currentTarget; const fields = Object.fromEntries(new FormData(form));
        try { if (await save(base, "POST", { action: "charge", label: fields.label, amountMinor: majorToMinor(asText(fields.amount)), dueAt: fields.dueAt })) form.reset(); }
        catch (cause) { setError((cause as Error).message); }
      }}><input name="label" placeholder="Manual charge label" aria-label="Manual charge label" required /><input name="amount" placeholder={`Amount (${currency})`} aria-label={`Manual charge amount in ${currency}`} inputMode="decimal" required /><input name="dueAt" type="date" aria-label="Manual charge due date" required /><button className="ga-btn ga-btn-primary">Add manual charge</button></form>}

      <h3>Payments</h3>
      {data.payments.map((payment) => <div className="gp-row" key={asText(payment.id)}><span>Payment #{asText(payment.id)} · charge #{asText(payment.charge_id)}</span><strong>{money(payment.amount_minor, currency)}</strong>{!readOnly && !payment.reversal_of && BigInt(asText(payment.amount_minor)) > BigInt(0) && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => { if (confirm("Reverse this payment?")) void save(base, "POST", { action: "payment", chargeId: payment.charge_id, reversalOf: payment.id }); }}>Reverse</button>}</div>)}
    </>}
  </section>;
}
