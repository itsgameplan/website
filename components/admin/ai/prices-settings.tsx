"use client";

import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { call, ErrorNote, OkNote, send, Tag, useApi } from "@/components/admin/intelligence/shared";
import { formatDate } from "@/lib/format";
import type { PriceView } from "@/lib/telemetry/price-admin";

type Unpriced = { provider: string; model: string; billing_tier: string; calls: number; first: string };
const TIERS = [["standard", "Standard"], ["batch", "Batch"], ["flex", "Flex"], ["fast", "Fast"], ["priority", "Priority"]] as const;
const UNITS = [["webSearch", "Web search"], ["fileSearch", "File search"], ["codeExecution", "Code execution"], ["mapsGrounding", "Maps lookup"], ["imageGeneration", "Image generation"]] as const;
const tierLabel = (tier: string) => TIERS.find(([id]) => id === tier)?.[1] ?? tier;

/** Settings > AI prices: what the models of clients' products cost. A price is never edited: a change is a new one from a date on. */
export function PricesSettings() {
  const { data, error, reload } = useApi<{ prices: PriceView[]; unpriced: Unpriced[] }>("/api/admin/ai-prices");
  const [find, setFind] = useState("");
  const [form, setForm] = useState<Partial<Unpriced> | null>(null);
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const [busy, setBusy] = useState(false);
  if (!data) return error ? <ErrorNote message={error} /> : <p className="ga-muted">Loading…</p>;
  const shown = data.prices.filter((p) => `${p.provider} ${p.model} ${p.billing_tier}`.toLowerCase().includes(find.trim().toLowerCase()));
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)), units = Object.fromEntries(UNITS.map(([id]) => [id, f[`unit-${id}`]]));
    setBusy(true); setMsg({ ok: "", err: "" });
    try { await call("/api/admin/ai-prices", send("POST", { ...f, units })); setForm(null); setMsg({ ok: "Price added. Calls since that date that had no price will get one shortly.", err: "" }); reload(); }
    catch (cause) { setMsg({ ok: "", err: (cause as Error).message }); }
    setBusy(false);
  };
  return <section className="ga-card gi-section">
    <header className="gp-section-head"><h2>AI prices</h2>{!form && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setForm({})}><Plus size={14} aria-hidden="true" /> Add price</button>}</header>
    <p className="ga-muted ga-small">Used to estimate what clients&apos; products spend. Prices are per million tokens. Recorded costs never change when a price does.</p>
    <div aria-live="polite"><OkNote message={msg.ok} /><ErrorNote message={msg.err} /></div>
    {data.unpriced.length > 0 && <div className="gi-waiting" role="status"><span>Used without a known price: {data.unpriced.map((u) => <button key={`${u.provider}${u.model}${u.billing_tier}`} type="button" className="ga-btn ga-btn-ghost gx-chip-btn" onClick={() => setForm(u)}>{u.model}{u.billing_tier === "standard" ? "" : ` (${tierLabel(u.billing_tier).toLowerCase()})`}, {u.calls} {u.calls === 1 ? "call" : "calls"}</button>)}</span></div>}
    {form && <form key={`${form.provider}${form.model}${form.billing_tier}`} className="gp-edit-form gp-form" onSubmit={save}>
      <div className="gp-form-pair">
        <label>Provider<input name="provider" required maxLength={40} defaultValue={form.provider} placeholder="openai" autoFocus /></label>
        <label>Model<input name="model" required maxLength={120} defaultValue={form.model} placeholder="Exactly as the provider writes it" /></label>
        <label>Billing<select name="billingTier" defaultValue={form.billing_tier ?? "standard"}>{TIERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Only for prompts over (tokens)<input name="inputOver" inputMode="numeric" defaultValue="0" /></label>
      </div>
      <div className="gp-form-pair">
        <label>Input<input name="input" required inputMode="decimal" placeholder="2.50" /></label><label>Output<input name="output" required inputMode="decimal" placeholder="10" /></label>
        <label>Cache read<input name="cacheRead" inputMode="decimal" placeholder="Empty if not stated" /></label><label>Cache write<input name="cacheWrite" inputMode="decimal" placeholder="Empty if not stated" /></label><label>Long cache write<input name="cacheWriteLong" inputMode="decimal" placeholder="Empty if not stated" /></label>
        <label>Currency<input name="currency" defaultValue="USD" maxLength={3} required /></label>
      </div>
      <details><summary>Charges per use and by region</summary><div className="gp-form-pair">{UNITS.map(([id, label]) => <label key={id}>{label}, each<input name={`unit-${id}`} inputMode="decimal" placeholder="0.01" /></label>)}<label>Surcharge for a fixed region (%)<input name="regionalPercent" inputMode="numeric" placeholder="10" /></label></div></details>
      <div className="gp-form-pair">
        <label>Valid from<input name="effectiveFrom" type="date" required defaultValue={form.first?.slice(0, 10)} /></label><label>Valid until<input name="effectiveTo" type="date" /></label>
        <label>Where the price comes from<input name="source" required maxLength={300} placeholder="Link to the provider's price page" /></label><label>Checked on<input name="verifiedOn" type="date" required /></label>
      </div>
      <p className="ga-muted ga-small">Leave a price empty when the provider doesn&apos;t state it. Costs with a missing part are marked as incomplete, never as free.</p>
      <div className="gp-form-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => setForm(null)}>Cancel</button><button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Adding…" : "Add price"}</button></div>
    </form>}
    <label className="ga-form"><span className="gi-sr">Find a model</span><input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a model" /></label>
    <div className="ai-prices" tabIndex={0} role="region" aria-label="Price list"><table>
      <thead><tr><th>Model</th><th>Billing</th><th>Input</th><th>Cache read</th><th>Cache write</th><th>Output</th><th>From</th><th>Source</th></tr></thead>
      <tbody>{shown.map((p) => <tr key={p.id}>
        <td><strong>{p.model}</strong><small>{p.provider}{p.input_over !== "0" ? `, prompts over ${Number(p.input_over).toLocaleString("en-US")}` : ""}</small></td>
        <td>{tierLabel(p.billing_tier)}</td><td>{p.input}</td><td>{p.cache_read ?? "Not stated"}</td><td>{p.cache_write === null ? "Not stated" : p.cache_write_long === null ? p.cache_write : `${p.cache_write} / ${p.cache_write_long}`}</td><td>{p.output}</td>
        <td>{formatDate(p.effective_from.slice(0, 10))}{!p.in_use && <Tag tone="muted">{p.effective_from > new Date().toISOString() ? "Later" : "Replaced"}</Tag>}</td>
        <td>{/^https:\/\//.test(p.source) ? <a className="gx-link" href={p.source} target="_blank" rel="noopener noreferrer">Price page</a> : p.source}<small>{p.currency}, checked {formatDate(p.verified_on)}</small></td>
      </tr>)}</tbody>
    </table>{!shown.length && <p className="ga-muted">No model matches.</p>}</div>
  </section>;
}
