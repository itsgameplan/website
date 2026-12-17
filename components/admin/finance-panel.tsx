"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, BriefcaseBusiness, CalendarClock, ChevronLeft, ChevronRight, Repeat, Search, TrendingUp, TriangleAlert, Wallet } from "lucide-react";
import type { AppUser } from "@/lib/permissions";
import { Donut, rise } from "@/components/admin/motion";
import { setUrlParams } from "@/components/admin/url-state";
import { Bar, ErrorLine, Head, STATUSES, canFinance, money, statusLabel, useLoad, type Finance } from "@/components/admin/workspace-shared";
import { percentOf } from "@/lib/money-input";

/** Rows per page. The server's default page is the same size, so the first render needs no fetch. */
const PAGE = 50;
const SORTABLE: { key: string; label: string }[] = [
  { key: "title", label: "Project" }, { key: "contract", label: "Contract" }, { key: "collected", label: "Collected" },
  { key: "outstanding", label: "Remaining" }, { key: "due", label: "Due" }, { key: "overdue", label: "Overdue" },
];

type Totals = Finance["totalsByCurrency"][number];
type FinanceView = Finance & { total: number; limit: number; offset: number; sort: string; dir: string };

function TrendChart({ items, currency }: { items: Finance["monthlyTrend"]; currency: string }) {
  const months = items.filter((m) => m.currency === currency).sort((a, b) => a.billing_month.localeCompare(b.billing_month)).slice(-12);
  if (!months.length) return <p className="gx-empty-line">No payments in this period.</p>;
  // bar heights are drawing geometry only; every amount that is written out comes from the exact minor-unit string
  const max = months.reduce((m, x) => { const v = Math.abs(Number(x.collected_minor)); return v > m ? v : m; }, 1);
  return (
    <div className="gx-chart" role="img" aria-label={`Collected per month, ${currency}: ${months.map((m) => `${m.billing_month} ${money(m.collected_minor, currency)}`).join("; ")}`}>
      {months.map((m, i) => (
        <div className="gx-chart-col" key={m.billing_month} title={`${m.billing_month}: ${money(m.collected_minor, currency)}`}>
          <span className="gx-chart-val">{money(m.collected_minor, "").trim().replace(/\.\d\d$/, "")}</span>
          <span className="gx-chart-bar" style={{ ["--h" as string]: `${Math.max(3, (100 * Math.abs(Number(m.collected_minor))) / max)}%`, ...rise(i) }} />
          <span className="gx-chart-label">{new Date(`${m.billing_month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}</span>
        </div>
      ))}
    </div>
  );
}

/** A slim meter for the finance cards: how big this figure is against its reference (a whole percent, computed exactly). */
function Meter({ value, of, tone }: { value: string; of: string; tone: string }) {
  const pct = percentOf(value, of) ?? 0;
  return <span className={`gx-meter gx-meter-${tone}`} aria-hidden="true"><span style={{ ["--w" as string]: `${pct}%` }} /></span>;
}

const minBig = (a: string, b: string) => (BigInt(a) < BigInt(b) ? a : b);

function CurrencyTiles({ total, many, ci }: { total: Totals; many: boolean; ci: number }) {
  const cur = String(total.currency);
  const contract = String(total.contract_minor), collected = String(total.collected_minor), remaining = String(total.outstanding_minor);
  const due = String(total.due_minor), overdue = String(total.overdue_minor), mrr = String(total.mrr_minor);
  const pct = percentOf(collected, contract) ?? 0;
  const remainingPct = percentOf(remaining, contract);
  const duePct = percentOf(minBig(collected, due), due);
  return (
    <div className="gx-currency">
      {many && <h2 className="gx-currency-title gx-rise" style={rise(ci * 6)}><span className="gx-cur-badge">{cur}</span>totals<span className="ga-small ga-muted">{String(total.projects)} {Number(total.projects) === 1 ? "project" : "projects"}</span></h2>}
      <div className="gx-fin-row">
        <article className="gx-fin-hero gx-glass gx-rise" style={rise(ci * 6 + 1)}>
          <Donut size={132} stroke={16} label={`${pct}% of ${money(contract, cur)} contracted is collected`} parts={[{ value: pct, className: "gx-arc-collected" }, { value: 100 - pct, className: "gx-arc-remaining" }]}>
            <strong>{pct}%</strong><small>collected</small>
          </Donut>
          <div className="gx-fin-hero-text">
            <div><span><i className="gx-dot gx-arc-contract" />Contracted</span><strong className="gx-money">{money(contract, cur)}</strong></div>
            <div><span><i className="gx-dot gx-arc-collected" />Collected</span><strong className="gx-money gx-pos">{money(collected, cur)}</strong></div>
          </div>
        </article>
        <article className="gx-fin-tile gx-glass gx-rise" style={rise(ci * 6 + 2)}>
          <span className="gx-fin-tile-top"><Wallet size={16} />Remaining</span>
          <strong className="gx-money">{money(remaining, cur)}</strong>
          <Meter value={remaining} of={contract} tone="amber" /><small>{remainingPct === null ? "No contracts" : `${remainingPct}% of contracted`}</small>
        </article>
        <article className="gx-fin-tile gx-glass gx-rise" style={rise(ci * 6 + 3)}>
          <span className="gx-fin-tile-top"><CalendarClock size={16} />Due to date</span>
          <strong className="gx-money">{money(due, cur)}</strong>
          <Meter value={minBig(collected, due)} of={due} tone="green" /><small>{duePct === null ? "Nothing due yet" : `${duePct}% of it collected`}</small>
        </article>
        <article className={`gx-fin-tile gx-glass gx-rise ${BigInt(overdue) > BigInt(0) ? "is-alert" : ""}`} style={rise(ci * 6 + 4)}>
          <span className="gx-fin-tile-top"><TriangleAlert size={16} />Overdue</span>
          <strong className="gx-money">{money(overdue, cur)}</strong>
          <Meter value={overdue} of={due} tone="red" /><small>{BigInt(overdue) > BigInt(0) ? "past its due date" : "Nothing late"}</small>
        </article>
        <article className="gx-fin-tile gx-glass gx-rise" style={rise(ci * 6 + 5)}>
          <span className="gx-fin-tile-top"><Repeat size={16} />Monthly income</span>
          <strong className="gx-money">{money(mrr, cur)}</strong>
          <span className="gx-fin-bars" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} className={BigInt(mrr) > BigInt(0) ? "is-on" : ""} />)}</span><small>{BigInt(mrr) > BigInt(0) ? `${money(BigInt(mrr) * BigInt(12), cur)} a year` : "No subscriptions"}</small>
        </article>
      </div>
    </div>
  );
}

/**
 * The Finance page. Filters, sort and page live in the address (q, status, currency, from, to, sort, dir, page), so a refresh
 * or a shared link shows the same table; sorting and paging happen on the server across all matching projects.
 * Totals are per currency over all matching projects, never across currencies.
 */
export function FinancePanel({ user, initial }: { user: AppUser; initial?: Finance }) {
  const searchParams = useSearchParams();
  const q = searchParams.get("q") ?? "";
  const status = searchParams.get("status") ?? "";
  const currency = searchParams.get("currency") ?? "";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const sort = SORTABLE.some((s) => s.key === searchParams.get("sort")) ? searchParams.get("sort")! : "title";
  const dir = searchParams.get("dir") === "desc" ? "desc" : "asc";
  const page = Math.max(1, Math.min(100_000, Number(searchParams.get("page")) || 1));
  // the server rendered `initial` for the default view: use it only when the address is the default view
  const [seeded] = useState(() => searchParams.toString() === "");

  const [text, setText] = useState(q);
  const [urlQ, setUrlQ] = useState(q);
  if (urlQ !== q) { setUrlQ(q); if (text.trim() !== q) setText(q); }
  useEffect(() => {
    if (text.trim() === q) return;
    const timer = window.setTimeout(() => setUrlParams({ q: text.trim() || null, page: null }), 250);
    return () => window.clearTimeout(timer);
  });

  const query = new URLSearchParams({ search: q, status, currency, from, to, sort, dir, limit: String(PAGE), offset: String((page - 1) * PAGE) });
  const filterQuery = new URLSearchParams({ search: q, status, currency });
  const { data, error, loading } = useLoad<FinanceView>(`/api/admin/finance?${query}`, seeded ? (initial as FinanceView | undefined) : undefined);
  if (!canFinance(user)) return <p role="alert">Finance access denied.</p>;

  const set = (changes: Record<string, string | number | null>) => setUrlParams({ page: null, ...changes });
  const many = (data?.totalsByCurrency.length ?? 0) > 1;
  const total = data?.total ?? 0;
  const last = Math.max(1, Math.ceil(total / PAGE));
  const shownFrom = total ? (page - 1) * PAGE + 1 : 0;
  const shownTo = Math.min(total, page * PAGE);
  const sortBy = (key: string) => { const nextDir = sort === key && dir === "asc" ? "desc" : "asc"; set({ sort: key === "title" ? null : key, dir: nextDir === "asc" ? null : nextDir }); };
  const empty = data && !data.totalsByCurrency.length;
  const filtered = Boolean(q || status || currency || from || to);

  return (
    <section className="ga-pad gx-page">
      <Head title="Finance" action={<a className="ga-btn ga-btn-ghost" href={`/api/admin/finance/export?${filterQuery}`} download title="Every project matching the search, status and currency filters, with exact amounts in minor units (up to 20,000 projects)">Download CSV</a>} />
      <ErrorLine message={error} />
      {empty && <div className="ga-empty gx-rise"><Wallet size={28} /><p>{filtered ? "No financial records match these filters." : "No financial records yet."}</p></div>}
      {data?.totalsByCurrency.map((t, ci) => <CurrencyTiles key={t.currency} total={t} many={many} ci={ci} />)}

      <div className="gx-toolbar gx-glass gx-rise" style={rise(8)} role="search" aria-label="Finance filters">
        <label className="ga-search"><Search size={15} aria-hidden="true" /><input aria-label="Search finance projects" placeholder="Search project or client" value={text} onChange={(e) => setText(e.target.value)} /></label>
        <select aria-label="Project status" value={status} onChange={(e) => set({ status: e.target.value })}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
        <input aria-label="Currency" placeholder="Currency (EGP)" defaultValue={currency} key={`cur-${currency}`} maxLength={3} onChange={(e) => { const v = e.target.value.toUpperCase(); e.target.value = v; if (v.length === 3 || v === "") set({ currency: v || null }); }} className="gx-narrow" />
        <input aria-label="Collected from date" type="date" value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value || null })} />
        <input aria-label="Collected to date" type="date" value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value || null })} />
        {filtered && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setUrlParams({ q: null, status: null, currency: null, from: null, to: null, page: null })}>Clear filters</button>}
      </div>

      <div className="gx-results" aria-busy={loading}>
        {data?.totalsByCurrency.map((t, ci) => {
          const cur = String(t.currency);
          const inRange = data.collectedInRangeByCurrency.find((r) => r.currency === cur)?.collected_minor ?? "0";
          return (
            <section key={cur} className="gx-card gx-glass gx-rise" style={rise(9 + ci)}>
              <header className="gx-card-head"><span className="gx-card-icon"><TrendingUp size={16} /></span><h2>Collected per month{many ? ` · ${cur}` : ""}</h2><span className="gx-push ga-small ga-muted">{from || to ? "selected period" : "all time"}: {money(inRange, cur)}</span></header>
              <TrendChart items={data.monthlyTrend} currency={cur} />
            </section>
          );
        })}
        {data && data.rows.length > 0 && (
          <section className="gx-card gx-glass gx-rise" style={rise(11)}>
            <header className="gx-card-head"><span className="gx-card-icon"><BriefcaseBusiness size={16} /></span><h2>Projects</h2><span className="ga-count">{total}</span></header>
            <div className="gx-fin-table" role="table" aria-label="Projects by contract, collected and remaining" aria-rowcount={total + 1}>
              <div className="gx-fin-tr gx-fin-wide gx-fin-th" role="row">
                {SORTABLE.map((c) => (
                  <span role="columnheader" key={c.key} aria-sort={sort === c.key ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                    <button type="button" className="gx-sort" onClick={() => sortBy(c.key)} aria-label={`Sort by ${c.label.toLowerCase()}${sort === c.key ? (dir === "asc" ? ", now ascending" : ", now descending") : ""}`}>
                      {c.label}{sort === c.key && (dir === "asc" ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
                    </button>
                  </span>
                ))}
                <span role="columnheader">Collected share</span>
              </div>
              {data.rows.map((r, i) => {
                const cur = String(r.currency);
                return (
                  <div role="row" className="gx-fin-tr gx-fin-wide gx-fin-linked gx-rise" style={rise(Math.min(i, 12))} key={String(r.project_id)}>
                    <span role="cell"><Link href={`/admin/projects/${r.project_id}?tab=financials`}><strong>{String(r.title)}</strong></Link><small>{String(r.client_name)}</small></span>
                    <span role="cell">{money(r.contract_minor, cur)}</span>
                    <span role="cell" className="gx-pos">{money(r.collected_minor, cur)}</span>
                    <span role="cell" className={BigInt(String(r.outstanding_minor)) > BigInt(0) ? "gx-neg" : ""}>{money(r.outstanding_minor, cur)}</span>
                    <span role="cell">{money(r.due_minor, cur)}</span>
                    <span role="cell" className={BigInt(String(r.overdue_minor)) > BigInt(0) ? "gx-neg" : ""}>{money(r.overdue_minor, cur)}</span>
                    <span role="cell"><Bar value={percentOf(r.collected_minor, r.contract_minor) ?? 0} tone="green" /></span>
                  </div>
                );
              })}
            </div>
            <nav className="gx-pager" aria-label="Finance pages">
              <span className="ga-small ga-muted" aria-live="polite">Showing {shownFrom}–{shownTo} of {total}</span>
              <span className="gx-push ga-actions">
                <button type="button" className="ga-btn ga-btn-ghost" disabled={page <= 1} onClick={() => setUrlParams({ page: page - 1 <= 1 ? null : page - 1 })} aria-label="Previous page"><ChevronLeft size={15} />Previous</button>
                <span className="ga-small ga-muted">Page {Math.min(page, last)} of {last}</span>
                <button type="button" className="ga-btn ga-btn-ghost" disabled={page >= last} onClick={() => setUrlParams({ page: page + 1 })} aria-label="Next page">Next<ChevronRight size={15} /></button>
              </span>
            </nav>
          </section>
        )}
        {data && !data.rows.length && total > 0 && page > 1 && <p className="gx-empty-line">This page is past the end. <button type="button" className="ga-link-btn" onClick={() => setUrlParams({ page: last <= 1 ? null : last })}>Go to the last page</button></p>}
      </div>
    </section>
  );
}
