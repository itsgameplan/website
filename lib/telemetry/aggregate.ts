import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { transaction } from "@/lib/project-writes";
import { checkDueAlerts } from "@/lib/telemetry/alerts";
import { dayIn } from "@/lib/telemetry/ingest";
import { latencyStep } from "@/lib/telemetry/metrics";
import { loadPrices, priceCall } from "@/lib/telemetry/pricing";

/**
 * Background work for production telemetry, run by the worker (lib/intelligence/worker.ts) and not tied to any AI
 * switch: daily totals, prices that were missing, deleting old events and budget warnings.
 *
 * A day's totals are made from its events every time, never adjusted, so running twice gives the same result. Events
 * mark their day in their own transaction; a mark that isn't visible yet stays for the next round.
 */
const SETTLE = "30 seconds";

/**
 * Applications that have to wait, in this process: a large day for ten times as long as adding it up took, so that it
 * doesn't keep the worker from its other jobs, and one that failed for 5 minutes, then 10, up to an hour.
 */
const resting = new Map<string, { until: number; failures: number }>();
const rested = () => [...resting].filter(([, r]) => r.until > Date.now()).map(([id]) => id);
async function withRest<T>(id: string, work: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try { const value = await work(), took = Date.now() - start; if (took > 3000) resting.set(id, { until: Date.now() + took * 10, failures: 0 }); else resting.delete(id); return value; }
  catch (error) { const failures = (resting.get(id)?.failures ?? 0) + 1; resting.set(id, { until: Date.now() + Math.min(60, 5 * 2 ** (failures - 1)) * 60_000, failures }); throw error; }
}

const DAILY = `INSERT INTO ai_usage_daily(deployment_id,project_id,environment,day,provider,model,feature,intent,currency,calls,succeeded,failed,retries,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,reasoning_tokens,cost_pico,reported_pico,partial_calls,unpriced_calls,missing_usage_calls,duration_calls,duration_ms_sum,duration_ms_max,no_token_calls,timeouts,counted_calls,counted_tokens,priced_calls)
  SELECT d.id,d.project_id,d.environment,e.day,e.provider,e.model,COALESCE(e.feature,''),COALESCE(e.intent,''),COALESCE(e.cost_currency,''),count(*),count(*) FILTER (WHERE e.outcome='success'),count(*) FILTER (WHERE e.outcome IN ('error','timeout')),count(e.retry_of),
    COALESCE(sum(e.input_tokens),0),COALESCE(sum(e.output_tokens),0),COALESCE(sum(e.cache_read_tokens),0),COALESCE(sum(COALESCE(e.cache_write_tokens,0)+COALESCE(e.cache_write_long_tokens,0)),0),COALESCE(sum(e.reasoning_tokens),0),
    COALESCE(sum(e.cost_pico),0),COALESCE(sum(e.cost_pico) FILTER (WHERE e.cost_basis='REPORTED'),0),count(*) FILTER (WHERE e.cost_basis='PARTIAL'),count(*) FILTER (WHERE e.cost_basis='UNPRICED'),count(*) FILTER (WHERE e.cost_basis='MISSING_USAGE'),
    count(e.duration_ms),COALESCE(sum(e.duration_ms),0),COALESCE(max(e.duration_ms),0),count(*) FILTER (WHERE (e.input_tokens IS NULL OR e.output_tokens IS NULL) AND e.cost_basis IS DISTINCT FROM 'NOT_BILLED'),count(*) FILTER (WHERE e.outcome='timeout' OR (e.outcome='error' AND e.error_category='timeout')),
    count(e.input_tokens+e.output_tokens),COALESCE(sum(e.input_tokens+e.output_tokens+COALESCE(e.cache_read_tokens,0)+COALESCE(e.cache_write_tokens,0)+COALESCE(e.cache_write_long_tokens,0)),0),count(e.cost_pico)
  FROM ai_usage_event e JOIN monitored_deployment d ON d.id=e.deployment_id WHERE e.deployment_id=$1 AND e.day=ANY($2::date[]) AND e.type='model.call'
  GROUP BY d.id,d.project_id,d.environment,e.day,e.provider,e.model,COALESCE(e.feature,''),COALESCE(e.intent,''),COALESCE(e.cost_currency,'')`;

// times of answers that arrived (a timeout says how long the limit is, not how fast the model was), and reasons of failures
const DETAIL = `INSERT INTO ai_call_detail_daily(deployment_id,project_id,environment,day,provider,model,kind,value,calls)
  SELECT d.id,d.project_id,d.environment,e.day,e.provider,e.model,x.kind,x.value,count(*) FROM ai_usage_event e JOIN monitored_deployment d ON d.id=e.deployment_id
    CROSS JOIN LATERAL (VALUES ('LATENCY', CASE WHEN e.outcome='success' THEN (${latencyStep("e.duration_ms")})::text END), ('ERROR', CASE WHEN e.outcome IN ('error','timeout') THEN COALESCE(e.error_category, CASE WHEN e.outcome='timeout' THEN 'timeout' ELSE 'other' END) END)) x(kind,value)
   WHERE e.deployment_id=$1 AND e.day=ANY($2::date[]) AND e.type='model.call' AND x.value IS NOT NULL GROUP BY d.id,d.project_id,d.environment,e.day,e.provider,e.model,x.kind,x.value`;
const SESSIONS = `INSERT INTO ai_session_day(deployment_id,day,session_digest,feature) SELECT DISTINCT deployment_id,day,session_digest,COALESCE(feature,'') FROM ai_usage_event WHERE deployment_id=$1 AND day=ANY($2::date[]) AND session_digest IS NOT NULL`;

// IS TRUE keeps the indexes that start with deployment_id out of it: with old statistics PostgreSQL took one of those and
// walked through all events of the deployment for every interaction, which took minutes for a day of 100,000 calls.
// an interaction or workflow belongs to the day, feature and intent of its first event, so it is counted exactly once
const ACTIVITY = `INSERT INTO ai_activity_daily(deployment_id,project_id,environment,day,feature,intent,interactions,workflows,workflows_completed,workflows_failed,workflows_handed_off,escalations,feature_uses)
  SELECT d.id,d.project_id,d.environment,x.day,COALESCE(x.feature,''),COALESCE(x.intent,''),sum(x.interactions),sum(x.workflows),sum(x.completed),sum(x.failed),sum(x.handed_off),sum(x.escalations),sum(x.uses) FROM (
    SELECT f.day,f.feature,f.intent,1 AS interactions,0 AS workflows,0 AS completed,0 AS failed,0 AS handed_off,0 AS escalations,0 AS uses
      FROM (SELECT DISTINCT ON (interaction_id, day) interaction_id,day,feature,intent FROM ai_usage_event WHERE deployment_id=$1 AND day=ANY($2::date[]) AND interaction_id IS NOT NULL ORDER BY interaction_id,day,occurred_at,id) f
      WHERE f.day = (SELECT p.day FROM ai_usage_event p WHERE (p.deployment_id=$1) IS TRUE AND p.interaction_id=f.interaction_id ORDER BY p.occurred_at LIMIT 1)
    UNION ALL SELECT day,feature,intent,0,1,(state='COMPLETED')::int,(state='FAILED')::int,handed_off::int,0,0 FROM ai_workflow WHERE deployment_id=$1 AND day=ANY($2::date[])
    UNION ALL SELECT day,feature,intent,0,0,0,0,0,(type='human.escalation')::int,(type='feature.used')::int FROM ai_usage_event WHERE deployment_id=$1 AND day=ANY($2::date[]) AND type IN ('human.escalation','feature.used')
  ) x JOIN monitored_deployment d ON d.id=$1 GROUP BY d.id,d.project_id,d.environment,x.day,COALESCE(x.feature,''),COALESCE(x.intent,'')`;

const LOCK = `hashtextextended('telemetry:' || $1::text, 0)`;
/** Makes the totals of the marked days again. The caller holds the deployment's lock. */
async function totals(client: PoolClient, deploymentId: string) {
  const marked = [...new Set((await client.query<{ day: string }>(`DELETE FROM ai_usage_pending WHERE deployment_id=$1 RETURNING day::text AS day`, [deploymentId])).rows.map((r) => r.day))];
  if (!marked.length) return;
  // later days with the same interactions as well: an interaction that turns out to have begun earlier moves there.
  // Days whose events were deleted keep the totals they have.
  const { rows } = await client.query<{ day: string }>(`SELECT x.day::text AS day FROM (SELECT m::date AS day FROM unnest($2::text[]) m
      UNION SELECT DISTINCT later.day FROM ai_usage_event later WHERE later.deployment_id=$1 AND later.day > (SELECT min(m::date) FROM unnest($2::text[]) m)
        AND later.interaction_id IN (SELECT e.interaction_id FROM ai_usage_event e WHERE e.deployment_id=$1 AND e.day=ANY($2::date[]) AND e.interaction_id IS NOT NULL)) x
    JOIN monitored_deployment d ON d.id=$1 WHERE d.purged_before IS NULL OR x.day >= d.purged_before`, [deploymentId, marked]);
  const days = rows.map((r) => r.day);
  if (!days.length) return;
  for (const table of ["ai_usage_daily", "ai_activity_daily", "ai_call_detail_daily", "ai_session_day"]) await client.query(`DELETE FROM ${table} WHERE deployment_id=$1 AND day=ANY($2::date[])`, [deploymentId, days]);
  for (const sql of [DAILY, ACTIVITY, DETAIL, SESSIONS]) await client.query(sql, [deploymentId, days]);
}

/** Brings the totals of one deployment up to date. False: another worker is on it. */
export const aggregateDeployment = (deploymentId: string): Promise<boolean> => transaction(async (client) => {
  await client.query(`SET LOCAL statement_timeout = '60s'`); // the worker also sends mail: one deployment must not hold it up
  // after a burst of events the planner still expects a handful, and would compare each event with every other one
  await client.query(`SET LOCAL enable_nestloop = off`);
  if (!(await client.query<{ ok: boolean }>(`SELECT pg_try_advisory_xact_lock(${LOCK}) AS ok`, [deploymentId])).rows[0].ok) return false;
  await totals(client, deploymentId);
  return true;
});

/**
 * Prices calls that had no price when they arrived, once a price that covers their date exists. Only those: an amount
 * that was recorded stays as it is, whatever prices do afterwards. `settle`: a price may have been in the middle of being
 * saved while the calls were checked, so it counts from a few seconds later, and each call is then looked at once.
 */
export async function repriceUnpriced(limit = 1000, settle = "5 seconds"): Promise<number> {
  const due = await pool.query<{ id: string; deployment_id: string; day: string; occurred_at: string | Date; provider: string; model: string; model_version: string | null; billing_tier: string; regional: boolean | null; units: Record<string, number> | null; i: string; o: string; cr: string | null; cw: string | null; cl: string | null }>(
    `SELECT id::text,deployment_id::text,day::text AS day,occurred_at,provider,model,model_version,billing_tier,regional,units,input_tokens::text AS i,output_tokens::text AS o,cache_read_tokens::text AS cr,cache_write_tokens::text AS cw,cache_write_long_tokens::text AS cl
       FROM ai_usage_event WHERE cost_basis='UNPRICED' AND price_checked_at < (SELECT max(created_at) + $2::interval FROM ai_model_price WHERE created_at <= clock_timestamp() - $2::interval) ORDER BY id LIMIT $1`, [limit, settle]);
  if (!due.rows.length) return 0;
  const prices = await loadPrices(true), n = (v: string | null) => (v === null ? null : Number(v));
  const priced = due.rows.map((r) => {
    const cost = priceCall(prices, { provider: r.provider, model: r.model, modelVersion: r.model_version ?? undefined, tokens: { input: n(r.i), output: n(r.o), cacheRead: n(r.cr), cacheWrite: n(r.cw), cacheWriteLong: n(r.cl) },
      units: r.units ?? undefined, billing: { tier: r.billing_tier as "standard", regional: r.regional ?? undefined } }, r.occurred_at);
    return { id: r.id, basis: cost.basis, pico: cost.pico === null ? null : String(cost.pico), currency: cost.currency, price: cost.priceId, deployment: r.deployment_id, day: r.day };
  });
  await transaction(async (client) => {
    await client.query(`UPDATE ai_usage_event e SET cost_basis=r.basis, cost_pico=r.pico, cost_currency=r.currency, price_id=r.price, price_checked_at=$2::timestamptz
      FROM jsonb_to_recordset($1::jsonb) AS r(id bigint,basis text,pico bigint,currency text,price bigint) WHERE e.id=r.id AND e.cost_basis='UNPRICED'`, [JSON.stringify(priced), prices.loadedAt]);
    await client.query(`INSERT INTO ai_usage_pending(deployment_id,day) SELECT DISTINCT r.deployment, r.day FROM jsonb_to_recordset($1::jsonb) AS r(deployment uuid,day date,basis text) WHERE r.basis <> 'UNPRICED'`, [JSON.stringify(priced)]);
  });
  return priced.length;
}

/** Deletes events older than the project's retention; daily totals stay. One deployment at a time, once a day each. */
export async function purgeOldEvents(now = new Date()): Promise<boolean> {
  const { rows } = await pool.query<{ id: string; timezone: string; retention_days: number }>(
    `SELECT d.id::text, a.timezone, a.retention_days FROM monitored_deployment d JOIN project_ai_config a ON a.project_id=d.project_id
      WHERE (d.purged_before IS NULL OR d.purged_before < ($1::timestamptz AT TIME ZONE 'UTC' - make_interval(days => a.retention_days + 1))::date) AND d.last_ingested_at IS NOT NULL AND d.id <> ALL($2::uuid[]) ORDER BY d.purged_before NULLS FIRST LIMIT 1`, [now.toISOString(), rested()]);
  const d = rows[0];
  if (!d) return false;
  const cutoff = dayIn(d.timezone, now.getTime() - d.retention_days * 86_400_000);
  // whatever still has to be added up is added up first, then those days are closed, both under the same lock
  await withRest(d.id, () => transaction(async (client) => {
    await client.query(`SET LOCAL statement_timeout = '60s'`);
    await client.query(`SET LOCAL enable_nestloop = off`);
    await client.query(`SELECT pg_advisory_xact_lock(${LOCK})`, [d.id]);
    await totals(client, d.id);
    await client.query(`UPDATE monitored_deployment SET purged_before=GREATEST(purged_before,$2::date) WHERE id=$1`, [d.id, cutoff]);
  }));
  // a task that is still going on is kept: otherwise its next event would count it a second time
  for (const [table, more] of [["ai_usage_event", ""], ["ai_workflow", " AND last_at < $2::date"], ["ai_session_day", ""]]) {
    let gone: number | null;
    do gone = (await pool.query(`DELETE FROM ${table} WHERE ctid IN (SELECT ctid FROM ${table} WHERE deployment_id=$1 AND day < $2::date${more} LIMIT 5000)`, [d.id, cutoff])).rowCount;
    while (gone);
  }
  return true;
}

const failed = (what: string, error: unknown) => console.error(`[telemetry] ${what} failed`, error instanceof Error ? error.name : "error", (error as { code?: string }).code ?? "");

/** One piece of telemetry work, if any is due. The worker calls it in turn with its other jobs. */
export async function runDueTelemetry(settle = SETTLE): Promise<boolean> {
  // each step on its own: one that fails must not keep the next ones, such as budget warnings, from running
  const step = async (what: string, work: () => Promise<boolean>) => {
    try { return await work(); }
    catch (error) { if ((error as { code?: string }).code !== "42P01") failed(what, error); return false; } // 42P01: the migration hasn't run yet
  };
  return await step("daily totals", async () => {
    const due = await pool.query<{ id: string }>(`SELECT deployment_id::text AS id FROM ai_usage_pending WHERE deployment_id <> ALL($2::uuid[]) GROUP BY deployment_id HAVING min(marked_at) <= now() - $1::interval ORDER BY min(marked_at) LIMIT 5`, [settle, rested()]);
    // one deployment that can't be added up must not keep the others waiting
    for (const { id } of due.rows) try { if (await withRest(id, () => aggregateDeployment(id))) return true; } catch (error) { failed("daily totals", error); }
    return false;
  }) || await step("pricing", async () => (await repriceUnpriced()) > 0) || await step("deleting old events", () => purgeOldEvents()) || await step("budget warnings", () => checkDueAlerts());
}
