"use client";

import type { ReactNode } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { setUrlParams } from "@/components/admin/url-state";
import { Tag } from "@/components/admin/intelligence/shared";
import { formatDate, humanize } from "@/lib/format";
import { COMPLEXITIES, COMPLEXITY_INFO, ENVIRONMENT_LABELS } from "@/lib/telemetry/classification";
import { formatPico, FORECAST_MIN_DAYS, RANGES, type BudgetView, type DataState, type ForecastGap, type Level, type Money, type Period } from "@/lib/telemetry/metrics";
import type { Comparison, Overview, Usage } from "@/lib/telemetry/reporting";

/** Pieces shared by the portfolio and the project screens of Production Intelligence. */

export const num = (n: number | string) => BigInt(n).toLocaleString("en-US");
const SHORT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
/** 1.2M, for headlines and axes; the exact number stands in the title or the table. */
export const short = (n: number) => SHORT.format(n);
export const pct = (n: number | null) => (n === null ? "Not available" : `${n}%`);
export const ms = (n: number | null) => (n === null ? "Not available" : n >= 10_000 ? `${(n / 1000).toFixed(0)} s` : n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${n} ms`);
export const chartMoney = (currency: string) => (n: number) => formatPico(BigInt(Math.round(n * 1e12)), currency);
const PROVIDERS: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic", gemini: "Google Gemini", google: "Google" };
export const providerName = (p: string) => PROVIDERS[p] ?? humanize(p);
/** "support_chat" as words; names that aren't on the project's list are kept as one group. */
export const category = (code: string) => (code === "" ? "Not stated" : code === "unlisted" ? "Not on the project's list" : humanize(code));

export const STATES: Record<DataState, { label: string; tone: "green" | "amber" | "muted"; hint: string }> = {
  RECEIVING: { label: "Receiving data", tone: "green", hint: "Usage data is arriving." },
  STALE: { label: "Gone quiet", tone: "amber", hint: "An application hasn't reported for two days. Figures may be too low." },
  AWAITING: { label: "Waiting for first event", tone: "amber", hint: "An application is registered but has never reported. Its use is unknown, not zero." },
  PAUSED: { label: "Monitoring paused", tone: "muted", hint: "Monitoring is paused, so recent use isn't recorded." },
  ENDED: { label: "Monitoring ended", tone: "muted", hint: "Monitoring has ended. Earlier figures are kept." },
  NO_DEPLOYMENT: { label: "No application connected", tone: "muted", hint: "No application reports for this environment, so nothing is known about its use." },
};
export const StateTag = ({ state, refused }: { state: DataState; refused?: boolean }) => <Tag tone={refused ? "red" : STATES[state].tone} title={refused ? "The last events were refused." : STATES[state].hint}>{refused ? "Events refused" : STATES[state].label}</Tag>;

export const GAPS: Record<ForecastGap, string> = {
  NO_DATA: "No usage this month yet", TOO_EARLY: `Needs ${FORECAST_MIN_DAYS} days of data`, SPARSE: "Too few days with usage", SILENT: "Data stopped arriving",
};
export const TONES: Record<Level, "ok" | "warn" | "high" | "over"> = { OK: "ok", WARN: "warn", HIGH: "high", REACHED: "over", EXCEEDED: "over" };

/** Amounts, each currency on its own. An empty list is nothing spent, unless calls exist whose price isn't known. */
export function amounts(cost: Money[] | null, usage?: Pick<Usage, "calls" | "unpriced" | "missingUsage"> | null): { main: string; rest: string[] } {
  if (cost === null) return { main: "Not shown to you", rest: [] };
  if (!cost.length) return { main: usage && usage.unpriced + usage.missingUsage > 0 ? "Not known" : "Nothing spent", rest: [] };
  const [main, ...rest] = cost.map((m) => formatPico(m.pico, m.currency));
  return { main, rest };
}
/** Why an amount may be too low. Empty when every call is counted in full. */
export function costGaps(u: Pick<Usage, "unpriced" | "partial" | "missingUsage">): string[] {
  const calls = (n: number) => `${num(n)} ${n === 1 ? "call" : "calls"}`;
  return [...(u.unpriced ? [`${calls(u.unpriced)} without a known price`] : []), ...(u.missingUsage ? [`${calls(u.missingUsage)} without token counts`] : []), ...(u.partial ? [`${calls(u.partial)} counted only in part`] : [])];
}
/** Says how solid an amount is: stated by the provider, worked out from prices, or incomplete. */
export function CostNote({ u }: { u: Usage }) {
  if (!u.cost) return null;
  const gaps = costGaps(u), stated = u.reported!.filter((m) => BigInt(m.pico) > BigInt(0)), reported = stated.length > 0, all = reported && u.cost.every((m) => stated.find((r) => r.currency === m.currency)?.pico === m.pico);
  if (!u.cost.length && !gaps.length) return null;
  return <p className="pi-note">{all ? "Costs as stated by the providers." : reported ? `Estimated from list prices, except ${stated.map((m) => formatPico(m.pico, m.currency)).join(" and ")} stated by providers.` : "Estimated from list prices. The provider's invoice decides."}{gaps.length > 0 && <strong> Real spend is higher: {gaps.join(", ")}.</strong>}</p>;
}

/** The change of the amount in the headline, which is in this currency. */
export const costChange = (c: Comparison | null, currency: string | undefined) => c?.cost?.find((m) => m.currency === currency)?.change ?? null;
/** A change is a direction, not good or bad in itself: more use costs more and is usually welcome. */
export function Change({ value, c }: { value: number | null; c: Pick<Comparison, "from" | "to"> | null }) {
  if (value === null || !c) return null;
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : ArrowRight;
  return <span className="pi-change" title={`Whole days, compared with ${formatDate(c.from)} to ${formatDate(c.to)}`}><Icon size={13} aria-hidden="true" />{value === 0 ? "Unchanged" : `${Math.abs(value)}% ${value > 0 ? "more" : "less"}`}<span className="gi-sr"> than in the days before</span></span>;
}

export function Kpi({ label, value, sub, children, title }: { label: string; value: ReactNode; sub?: ReactNode; children?: ReactNode; title?: string }) {
  return <article className="pi-kpi gx-glass"><h2>{label}</h2><strong title={title}>{value}</strong>{children}{sub && <div className="pi-sub">{sub}</div>}</article>;
}
export function Card({ title, note, wide, action, children }: { title: string; note?: ReactNode; wide?: boolean; action?: ReactNode; children: ReactNode }) {
  return <section className={`pi-card gp-section gx-glass ${wide ? "is-wide" : ""}`}><header><div><h2>{title}</h2>{note && <p>{note}</p>}</div>{action}</header>{children}</section>;
}
export const budgetSub = (b: BudgetView, currency: string) => (BigInt(b.remaining) >= BigInt(0) ? `${formatPico(b.remaining, currency)} left` : `${formatPico(String(-BigInt(b.remaining)), currency)} over`);

/* ───────────── filters ───────────── */

const KEYS = ["range", "from", "to", "environment", "project", "complexity", "provider", "model", "deployment"] as const;
type Key = (typeof KEYS)[number];
/** The filters in the address, as a query for the API or for a link. */
export function useFilterQuery(only: readonly Key[] = KEYS) {
  const search = useSearchParams(), q = new URLSearchParams();
  for (const key of only) { const value = search.get(key); if (value) q.set(key, value); }
  return q.toString();
}
export const PROJECT_KEYS = ["range", "from", "to", "environment", "provider", "model", "deployment"] as const;

export function Filters({ period, choices, project, children }: { period: Period | null; choices: Overview["choices"] | null; /** on a project's own page */ project?: boolean; children?: ReactNode }) {
  const search = useSearchParams(), get = (key: Key) => search.get(key) ?? "", set = (changes: Partial<Record<Key | "page", string | null>>) => setUrlParams({ page: null, ...changes });
  const providers = [...new Set(choices?.models.map((m) => m.provider))], models = choices?.models.filter((m) => !get("provider") || m.provider === get("provider")).map((m) => m.model) ?? [];
  const select = (key: Key, name: string, all: string | null, options: (readonly [string, string])[], changes: (value: string) => Partial<Record<Key, string | null>> = (value) => ({ [key]: value || null })) => {
    const value = get(key), shown = !value || options.some(([v]) => v === value) ? options : [...options, [value, value] as const];
    return <select aria-label={name} value={value} onChange={(e) => set(changes(e.target.value))}>{all !== null && <option value="">{all}</option>}{shown.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>;
  };
  const extra = (["project", "complexity", "provider", "model", "deployment"] as const).filter((k) => get(k) && !(project && (k === "project" || k === "complexity")));
  const custom = get("range") === "custom";
  return <div className="gx-toolbar gx-glass pi-filters" role="group" aria-label="Filters">
    <select aria-label="Period" value={get("range") || "month"} onChange={(e) => set(e.target.value === "custom" ? { range: "custom", from: period?.from ?? null, to: period?.to ?? null } : { range: e.target.value === "month" ? null : e.target.value, from: null, to: null })}>
      {Object.entries(RANGES).map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
    {custom && <>
      <input type="date" aria-label="From" value={get("from")} max={get("to") || period?.today} onChange={(e) => set({ from: e.target.value || null })} />
      <input type="date" aria-label="To" value={get("to")} min={get("from")} max={period?.today} onChange={(e) => set({ to: e.target.value || null })} />
    </>}
    {select("environment", "Environment", null, Object.entries(ENVIRONMENT_LABELS).map(([v, text]) => [v === "PRODUCTION" ? "" : v, text] as const))}
    {!project && select("project", "Project", "All projects", choices?.projects.map((p) => [p.id, p.title] as const) ?? [], (value) => ({ project: value || null, deployment: null }))}
    {!project && select("complexity", "AI level", "Any AI level", COMPLEXITIES.map((c) => [c, COMPLEXITY_INFO[c].label] as const))}
    {(project || get("project")) && (choices?.deployments.length ?? 0) > 1 && select("deployment", "Application", "All applications", choices!.deployments.map((d) => [d.id, `${d.name}, ${ENVIRONMENT_LABELS[d.environment].toLowerCase()}`] as const))}
    {(providers.length > 0 || get("provider")) && select("provider", "Provider", "All providers", providers.map((p) => [p, providerName(p)] as const), (value) => ({ provider: value || null, model: null }))}
    {(models.length > 0 || get("model")) && select("model", "Model", "All models", [...new Set(models)].map((m) => [m, m] as const))}
    {extra.length > 0 && <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" onClick={() => set(Object.fromEntries(extra.map((k) => [k, null])))}>Clear filters</button>}
    {children}
  </div>;
}
export const periodText = (p: Period) => (p.from === p.to ? formatDate(p.from) : `${formatDate(p.from)} to ${formatDate(p.to)}`);
