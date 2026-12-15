import { pool } from "@/lib/db";
import { ADMIN_TIME_ZONE } from "@/lib/format";
import { refreshStaleSummaries } from "@/lib/finance";
import { Params, QueryError, STATUSES, validDay, visibleSql, type Scope } from "@/lib/read-sql";

/**
 * The Finance page, the dashboard's financial snapshot and the CSV export, all read from the per-project summaries
 * (project_financial_summary) and the collection ledger (project_collection_event) with aggregation done in SQL.
 * Money is BIGINT minor units, read as text and never added across currencies.
 */

export const MINOR = ["contract_minor", "mrr_minor", "due_minor", "collected_minor", "outstanding_minor", "overdue_minor"] as const;
type MinorKey = (typeof MINOR)[number];

export type FinanceFilters = { search?: string; status?: string; currency?: string; from?: string; to?: string; sort?: string; dir?: string; limit?: number; offset?: number };
export type FinanceRow = { id: number; project_id: number; title: string; client_name: string; status: string; currency: string; calculated_at: string } & Record<MinorKey, string>;
export type CurrencyTotals = { currency: string; projects: number } & Record<MinorKey, string>;

/** Subscription income stops with a cancelled project, whatever the stored summary says (a status change needs no rebuild). */
const MRR = `CASE WHEN p.status = 'CANCELLED' THEN 0 ELSE s.mrr_minor END`;
/** A summary with all-zero money (every project starts with an empty EGP one) is not a financial record: it adds no row, no total, no currency. */
const HAS_MONEY = `(s.contract_minor <> 0 OR ${MRR} <> 0 OR s.due_minor <> 0 OR s.collected_minor <> 0 OR s.outstanding_minor <> 0 OR s.overdue_minor <> 0)`;

const SORTS: Record<string, string> = {
  title: "p.title", client: "p.client_name", status: "p.status", currency: "s.currency",
  contract: "s.contract_minor", collected: "s.collected_minor", outstanding: "s.outstanding_minor", due: "s.due_minor", overdue: "s.overdue_minor", mrr: MRR,
};
export const FINANCE_SORTS = Object.keys(SORTS);
/** Largest CSV, in projects. Beyond it the export asks for a filter instead of building an unbounded response. */
export const MAX_EXPORT_ROWS = 20_000;
const EXPORT_PAGE = 500;

function checked(input: FinanceFilters) {
  for (const d of [input.from, input.to]) if (d && !validDay(d)) throw new QueryError("Dates must be valid YYYY-MM-DD dates.");
  if (input.from && input.to && input.from > input.to) throw new QueryError("Start date must precede end date.");
  if (input.currency && !/^[A-Z]{3}$/.test(input.currency)) throw new QueryError("Currency must be a three-letter ISO code.");
  if (input.status && !STATUSES.includes(input.status as (typeof STATUSES)[number])) throw new QueryError("Project status is invalid.");
  const sort = input.sort || "title";
  if (!SORTS[sort]) throw new QueryError("Invalid finance sort.");
  const dir = input.dir === "desc" ? "desc" : input.dir && input.dir !== "asc" ? null : "asc";
  if (!dir) throw new QueryError("Sort direction must be asc or desc.");
  const limit = Number.isSafeInteger(input.limit) && input.limit! >= 1 ? Math.min(input.limit!, 100) : 50;
  const offset = Number.isSafeInteger(input.offset) && input.offset! >= 0 ? input.offset! : 0;
  return { ...input, search: (input.search ?? "").trim().slice(0, 120), sort, dir, limit, offset };
}

/** WHERE clauses shared by the table, the totals and the ledger queries: visibility, search, status. */
function projectWhere(scope: Scope, f: { search: string; status?: string }, params: Params) {
  const where = [visibleSql(scope, params)];
  if (f.search) { const like = params.add(`%${f.search.replace(/[\\%_]/g, "\\$&")}%`); where.push(`(p.title ILIKE ${like} OR p.client_name ILIKE ${like})`); }
  if (f.status) where.push(`p.status = ${params.add(f.status)}`);
  return where;
}

const sums = MINOR.map((k) => (k === "mrr_minor" ? `COALESCE(SUM(${MRR}), 0)::text AS mrr_minor` : `COALESCE(SUM(s.${k}), 0)::text AS ${k}`)).join(", ");

export async function financeReport(scope: Scope, input: FinanceFilters = {}, now: Date = new Date()) {
  const f = checked(input);
  await refreshStaleSummaries(now);

  const params = new Params();
  const where = [...projectWhere(scope, f, params), HAS_MONEY];
  if (f.currency) where.push(`s.currency = ${params.add(f.currency)}`);
  const from = `FROM project_financial_summary s JOIN project p ON p.id = s.project_id WHERE ${where.join(" AND ")}`;
  const order = `${SORTS[f.sort]} ${f.dir.toUpperCase()}${f.sort === "title" ? "" : ", p.title ASC"}, s.project_id ASC`;
  const rowsSql = `SELECT s.project_id, p.title, p.client_name, p.status, s.currency, s.calculated_at,
      s.contract_minor::text, ${MRR}::text AS mrr_minor, s.due_minor::text, s.collected_minor::text, s.outstanding_minor::text, s.overdue_minor::text
    ${from} ORDER BY ${order} LIMIT ${params.add(f.limit)} OFFSET ${params.add(f.offset)}`;
  const rowsValues = [...params.values];
  const totalsValues = rowsValues.slice(0, -2);

  // the ledger (trend and "in range"): same project filters, no summary, optional date range. Each statement numbers its own parameters.
  const ledgerPart = (lp: Params) => {
    const lwhere = projectWhere(scope, f, lp);
    if (f.currency) lwhere.push(`e.currency = ${lp.add(f.currency)}`);
    if (f.from) lwhere.push(`e.created_at >= (${lp.add(f.from)}::date)::timestamp AT TIME ZONE ${lp.add(ADMIN_TIME_ZONE)}::text`);
    if (f.to) lwhere.push(`e.created_at < (${lp.add(f.to)}::date + 1)::timestamp AT TIME ZONE ${lp.add(ADMIN_TIME_ZONE)}::text`);
    return `FROM project_collection_event e JOIN project p ON p.id = e.project_id WHERE ${lwhere.join(" AND ")}`;
  };
  const rangeP = new Params(), trendP = new Params();
  const rangeSql = `SELECT e.currency, COALESCE(SUM(e.delta_minor), 0)::text AS collected_minor ${ledgerPart(rangeP)} GROUP BY e.currency ORDER BY e.currency`;
  const trendLedger = ledgerPart(trendP);
  const month = `to_char(e.created_at AT TIME ZONE ${trendP.add(ADMIN_TIME_ZONE)}::text, 'YYYY-MM')`;
  // the 12 latest months of each currency (not 24 rows overall)
  const trendSql = `SELECT currency, billing_month, collected_minor FROM (
        SELECT e.currency, ${month} AS billing_month, SUM(e.delta_minor)::text AS collected_minor,
               row_number() OVER (PARTITION BY e.currency ORDER BY ${month} DESC) AS rn
          ${trendLedger} GROUP BY e.currency, ${month}) t WHERE rn <= 12 ORDER BY currency, billing_month`;

  const [rows, totals, ranged, trend] = await Promise.all([
    pool.query(rowsSql, rowsValues),
    pool.query(`SELECT s.currency, count(*)::int AS projects, ${sums} ${from} GROUP BY s.currency ORDER BY s.currency`, totalsValues),
    pool.query(rangeSql, rangeP.values),
    pool.query(trendSql, trendP.values),
  ]);

  const totalsByCurrency = totals.rows.map((t) => ({ currency: String(t.currency), projects: Number(t.projects), ...Object.fromEntries(MINOR.map((k) => [k, String(t[k])])) })) as CurrencyTotals[];
  return {
    rows: rows.rows.map((r) => ({
      id: Number(r.project_id), project_id: Number(r.project_id), title: String(r.title), client_name: String(r.client_name), status: String(r.status), currency: String(r.currency),
      calculated_at: new Date(r.calculated_at as string).toISOString(), ...Object.fromEntries(MINOR.map((k) => [k, String(r[k])])),
    })) as FinanceRow[],
    totalsByCurrency,
    collectedInRangeByCurrency: ranged.rows.map((r) => ({ currency: String(r.currency), collected_minor: String(r.collected_minor) })),
    monthlyTrend: trend.rows.map((r) => ({ currency: String(r.currency), billing_month: String(r.billing_month), collected_minor: String(r.collected_minor) })),
    total: totalsByCurrency.reduce((n, t) => n + t.projects, 0),
    limit: f.limit, offset: f.offset, sort: f.sort, dir: f.dir,
  };
}
export type FinanceData = Awaited<ReturnType<typeof financeReport>>;

/** Per-currency totals only (the dashboard's financial snapshot): one query, no table, no ledger. */
export async function financeTotals(scope: Scope, now: Date = new Date()): Promise<CurrencyTotals[]> {
  await refreshStaleSummaries(now);
  const params = new Params();
  const where = [visibleSql(scope, params), HAS_MONEY];
  const { rows } = await pool.query(`SELECT s.currency, count(*)::int AS projects, ${sums} FROM project_financial_summary s JOIN project p ON p.id = s.project_id WHERE ${where.join(" AND ")} GROUP BY s.currency ORDER BY s.currency`, params.values);
  return rows.map((t) => ({ currency: String(t.currency), projects: Number(t.projects), ...Object.fromEntries(MINOR.map((k) => [k, String(t[k])])) })) as CurrencyTotals[];
}

/**
 * Every row of the report for the CSV, in pages of EXPORT_PAGE read with a keyset (title, id), so memory stays flat and
 * a later page is as cheap as the first. Filters are the report's (search, status, currency); the order is fixed.
 * Refuses more than MAX_EXPORT_ROWS projects.
 */
export async function* financeExportRows(scope: Scope, input: FinanceFilters = {}, now: Date = new Date()): AsyncGenerator<FinanceRow[]> {
  const f = checked({ ...input, from: undefined, to: undefined });
  await refreshStaleSummaries(now);
  const base = new Params();
  const baseWhere = [...projectWhere(scope, f, base), HAS_MONEY];
  if (f.currency) baseWhere.push(`s.currency = ${base.add(f.currency)}`);
  const count = await pool.query(`SELECT count(*)::int AS n FROM project_financial_summary s JOIN project p ON p.id = s.project_id WHERE ${baseWhere.join(" AND ")}`, base.values);
  if (Number(count.rows[0].n) > MAX_EXPORT_ROWS) throw new QueryError(`The export is limited to ${MAX_EXPORT_ROWS.toLocaleString("en-US")} projects. Narrow it with a search, status or currency filter.`);

  let last: { title: string; id: string } | null = null;
  for (;;) {
    const p = new Params();
    const where = [...projectWhere(scope, f, p), HAS_MONEY];
    if (f.currency) where.push(`s.currency = ${p.add(f.currency)}`);
    if (last) where.push(`(p.title, s.project_id) > (${p.add(last.title)}, ${p.add(last.id)}::bigint)`);
    const { rows } = await pool.query(`SELECT s.project_id, p.title, p.client_name, p.status, s.currency, s.calculated_at,
        s.contract_minor::text, ${MRR}::text AS mrr_minor, s.due_minor::text, s.collected_minor::text, s.outstanding_minor::text, s.overdue_minor::text
      FROM project_financial_summary s JOIN project p ON p.id = s.project_id WHERE ${where.join(" AND ")}
      ORDER BY p.title ASC, s.project_id ASC LIMIT ${p.add(EXPORT_PAGE)}`, p.values);
    if (!rows.length) return;
    yield rows.map((r) => ({
      id: Number(r.project_id), project_id: Number(r.project_id), title: String(r.title), client_name: String(r.client_name), status: String(r.status), currency: String(r.currency),
      calculated_at: new Date(r.calculated_at as string).toISOString(), ...Object.fromEntries(MINOR.map((k) => [k, String(r[k])])),
    })) as FinanceRow[];
    const tail = rows[rows.length - 1];
    last = { title: String(tail.title), id: String(tail.project_id) };
    if (rows.length < EXPORT_PAGE) return;
  }
}
