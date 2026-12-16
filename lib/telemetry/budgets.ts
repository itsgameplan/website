import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { budgetView, dataState, forecast, PICO_PER_MINOR, sumMoney, type BudgetView, type DataState, type DeploymentState, type ForecastGap, type Money, type MonthProgress, type Thresholds } from "@/lib/telemetry/metrics";

/**
 * A calendar month of a project's production use, next to its budgets. Always the project's own month (its reporting
 * time zone), the production environment and every provider: a budget is for the whole, so screen filters don't change it.
 * Read from daily totals. Both the screens and the warnings use this, so they can't disagree.
 */
export type MonthStatus = {
  projectId: string; month: string; timezone: string; state: DataState; thresholds: Thresholds; progress: MonthProgress; /** the first data came after the month began, so time counts from there */ midMonth: boolean;
  /** spent this month, every currency on its own */
  spent: Money[]; projected: Money[] | null; gap: ForecastGap | null; tokens: string; calls: number;
  /** calls the amounts leave out or count only in part, and calls without token counts */
  unpriced: number; partial: number; missingUsage: number; noTokens: number;
  budget: { minor: string; currency: string } | null; money: BudgetView | null; tokenBudget: BudgetView | null;
};
type Row = { project_id: string; timezone: string; minor: string | null; budget_currency: string | null; token_budget: string | null; warn_percent: number; high_percent: number; month: string; start_ms: string; end_ms: string; mid_month: boolean; active_days: number; calls: string; tokens: string; unpriced: string; partial: string; missing: string; no_tokens: string; spent: Money[] | null; deployments: DeploymentState[] | null };

/** `monthsAgo` 1 = the month before, for events that arrived late. */
export async function monthStatus(projectIds: readonly string[], now = new Date(), monthsAgo = 0, db: Pick<typeof pool, "query"> | PoolClient = pool): Promise<Map<string, MonthStatus>> {
  if (!projectIds.length) return new Map();
  const ms = (day: string) => `(extract(epoch FROM (${day})::timestamp AT TIME ZONE c.timezone) * 1000)::bigint::text`;
  const { rows } = await (db as PoolClient).query<Row>(`SELECT c.project_id::text, c.timezone, c.monthly_budget_minor::text AS minor, c.budget_currency, c.monthly_token_budget::text AS token_budget, c.warn_percent, c.high_percent, to_char(m.first,'YYYY-MM') AS month,
      ${ms("GREATEST(m.first, CASE WHEN f.day < m.next THEN f.day END)")} AS start_ms, ${ms("m.next")} AS end_ms, COALESCE(f.day > m.first AND f.day < m.next, false) AS mid_month,
      u.active_days, u.calls::text, u.tokens::text, u.unpriced::text, u.partial::text, u.missing::text, u.no_tokens::text, s.spent, d.deployments
    FROM project_ai_config c
    CROSS JOIN LATERAL (SELECT (date_trunc('month', $2::timestamptz AT TIME ZONE c.timezone) - make_interval(months => $3::int))::date AS first, (date_trunc('month', $2::timestamptz AT TIME ZONE c.timezone) - make_interval(months => $3::int - 1))::date AS next) m
    LEFT JOIN LATERAL (SELECT min(day) AS day FROM ai_usage_daily WHERE project_id=c.project_id AND environment='PRODUCTION') f ON true
    LEFT JOIN LATERAL (SELECT count(DISTINCT day)::int AS active_days, COALESCE(sum(calls),0) AS calls, COALESCE(sum(input_tokens+output_tokens+cache_read_tokens+cache_write_tokens),0) AS tokens, COALESCE(sum(unpriced_calls),0) AS unpriced, COALESCE(sum(partial_calls),0) AS partial, COALESCE(sum(missing_usage_calls),0) AS missing, COALESCE(sum(no_token_calls),0) AS no_tokens
      FROM ai_usage_daily WHERE project_id=c.project_id AND environment='PRODUCTION' AND day >= m.first AND day < m.next) u ON true
    LEFT JOIN LATERAL (SELECT json_agg(json_build_object('currency',currency,'pico',pico::text)) AS spent FROM (SELECT currency, sum(cost_pico) AS pico FROM ai_usage_daily WHERE project_id=c.project_id AND environment='PRODUCTION' AND currency <> '' AND day >= m.first AND day < m.next GROUP BY currency) x) s ON true
    LEFT JOIN LATERAL (SELECT json_agg(json_build_object('monitoring',monitoring,'service_status',service_status,'last_ingested_at',last_ingested_at)) AS deployments FROM monitored_deployment WHERE project_id=c.project_id AND environment='PRODUCTION') d ON true
    WHERE c.project_id=ANY($1::bigint[]) AND c.uses_ai`, [projectIds, now.toISOString(), monthsAgo]);
  return new Map(rows.map((r) => {
    const state = dataState(r.deployments ?? [], now.getTime()), thresholds = { warn: r.warn_percent, high: r.high_percent };
    const progress: MonthProgress = { startMs: Number(r.start_ms), endMs: Number(r.end_ms), nowMs: now.getTime(), activeDays: r.active_days, silent: state !== "RECEIVING" };
    const spent = sumMoney(r.spent ?? []), zero = BigInt(0), possible = forecast(zero, progress), gap = "gap" in possible ? possible.gap : null;
    const ahead = (pico: string) => { const f = forecast(BigInt(pico), progress); return "value" in f ? String(f.value) : "0"; };
    return [r.project_id, {
      projectId: r.project_id, month: r.month, timezone: r.timezone, state, thresholds, progress, midMonth: r.mid_month, spent,
      projected: gap ? null : spent.map((m) => ({ currency: m.currency, pico: ahead(m.pico) })), gap,
      tokens: r.tokens, calls: Number(r.calls), unpriced: Number(r.unpriced), partial: Number(r.partial), missingUsage: Number(r.missing), noTokens: Number(r.no_tokens),
      budget: r.minor ? { minor: r.minor, currency: r.budget_currency! } : null,
      money: r.minor ? budgetView(BigInt(r.minor) * PICO_PER_MINOR, BigInt(spent.find((m) => m.currency === r.budget_currency)?.pico ?? 0), progress, thresholds) : null,
      tokenBudget: r.token_budget ? budgetView(BigInt(r.token_budget), BigInt(r.tokens), progress, thresholds) : null,
    } satisfies MonthStatus];
  }));
}

/** What is sent to the browser: no money for people without finance access, not even that a limit was passed. */
export function monthFor(s: MonthStatus, finance: boolean) {
  return {
    month: s.month, timezone: s.timezone, state: s.state, thresholds: s.thresholds, gap: s.gap, progress: s.progress, midMonth: s.midMonth,
    tokens: s.tokens, calls: s.calls, unpriced: s.unpriced, partial: s.partial, missingUsage: s.missingUsage, noTokens: s.noTokens, tokenBudget: s.tokenBudget,
    finance: finance ? { spent: s.spent, projected: s.projected, budget: s.budget, money: s.money } : null,
  };
}
export type MonthView = ReturnType<typeof monthFor>;
