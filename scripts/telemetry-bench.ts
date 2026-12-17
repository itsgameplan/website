/** Real-PostgreSQL check of the telemetry intake: exact totals under concurrency, and speed with synthetic events (local database only).
 *  node --import tsx --import ./tests/helpers/register.mjs scripts/telemetry-bench.ts */
import { randomUUID } from "node:crypto";

async function main() {
  if (process.env.DATABASE_TARGET !== "local" || !/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.LOCAL_DATABASE_URL ?? "")) throw new Error("Set DATABASE_TARGET=local and a LOCAL_DATABASE_URL on this computer.");
  const { pool } = await import("@/lib/db"), { ingest, authenticate } = await import("@/lib/telemetry/ingest"), { aggregateDeployment } = await import("@/lib/telemetry/aggregate"), P = await import("@/lib/telemetry/projects");
  const user = (await pool.query(`SELECT id FROM "user" LIMIT 1`)).rows[0].id, newProject = async () => String((await pool.query(`INSERT INTO project(slug,title,client_name) VALUES($1,'Bench','Bench') RETURNING id`, [`bench-${randomUUID()}`])).rows[0].id);
  const app = async () => { const id = await newProject(); await P.saveAiConfig(id, { usesAi: true, complexity: "LOW", timezone: "UTC" }, user, { finance: true }); const d = await P.addDeployment(id, { name: "b", environment: "PRODUCTION", applicationId: "bench" }, user); const s = await authenticate(`Bearer ${(await P.issueKey(id, d, {}, user)).key}`); if ("status" in s) throw new Error("no sender"); return s; };
  const midday = Math.min(Date.now(), new Date().setUTCHours(12, 0, 0, 0)), models = ["claude-haiku-5-5", "claude-opus-5-5", "gpt-5.5"];
  const event = (i: number) => ({ schemaVersion: 1, eventId: randomUUID(), type: "model.call", occurredAt: new Date(midday - (i % 3000) * 1000).toISOString(), provider: i % 3 === 2 ? "openai" : "anthropic", model: models[i % 3], tokens: { input: 1000, output: 100, cacheRead: 500 }, outcome: "success", durationMs: 800, workflowId: `workflow-${i >> 2}`, interactionId: `interaction-${i >> 1}` });
  const ms = async <T>(work: () => Promise<T>) => { const t = performance.now(), value = await work(); return { value, ms: Math.round(performance.now() - t) }; };
  const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)];

  /* 1. the same 2,000 events from 12 senders at once, each in another order and cut, while totals are being made */
  const a = await app(), events = Array.from({ length: 2000 }, (_, i) => event(i));
  const shuffled = () => events.map((e) => [Math.random(), e] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  let accepted = 0, busy = true;
  const adding = (async () => { while (busy) await aggregateDeployment(a.deploymentId); })();
  await Promise.all(Array.from({ length: 12 }, async () => { const mine = shuffled(); for (let i = 0; i < mine.length; i += 250) { const r = await ingest(a, mine.slice(i, i + 250)); accepted += r.accepted; } }));
  busy = false; await adding; await aggregateDeployment(a.deploymentId);
  const t = (await pool.query(`SELECT sum(calls)::int AS calls, sum(input_tokens)::int AS input FROM ai_usage_daily WHERE deployment_id=$1`, [a.deploymentId])).rows[0], w = (await pool.query(`SELECT sum(workflows)::int AS workflows, sum(interactions)::int AS interactions FROM ai_activity_daily WHERE deployment_id=$1`, [a.deploymentId])).rows[0];
  const right = accepted === 2000 && t.calls === 2000 && t.input === 2_000_000 && w.workflows === 500 && w.interactions === 1000;
  console.log("concurrent duplicates", { sent: 24_000, accepted, ...t, ...w, right });
  if (!right) process.exitCode = 1;

  /* 2. intake speed: batches of 500 and single events, 8 at a time */
  const b = await app(), total = 100_000, times: number[] = []; let next = 0;
  const load = await ms(() => Promise.all(Array.from({ length: 8 }, async () => { while (next < total) { const from = next; next += 500; const body = Array.from({ length: 500 }, (_, i) => event(from + i)); times.push((await ms(() => ingest(b, body))).ms); } })));
  const singles: number[] = []; await Promise.all(Array.from({ length: 8 }, async () => { for (let i = 0; i < 100; i++) singles.push((await ms(() => ingest(b, [event(i)]))).ms); }));
  console.log("intake", { events: total, perSecond: Math.round(total / (load.ms / 1000)), batchP50: pct(times, 0.5), batchP95: pct(times, 0.95), singleP50: pct(singles, 0.5), singleP95: pct(singles, 0.95) });
  console.log("totals of one day with 100,000 calls", { ms: (await ms(() => aggregateDeployment(b.deploymentId))).ms });

  /* 3. the screens with 400 AI projects x 365 days x 8 rows, and the project with the 100,000 events among them */
  await pool.query(`WITH p AS (INSERT INTO project(slug,title,client_name) SELECT 'bench-y-'||gen_random_uuid(),'Bench '||n,'Bench' FROM generate_series(1,400) n RETURNING id), c AS (INSERT INTO project_ai_config(project_id,uses_ai,complexity,timezone,monthly_budget_minor,budget_currency) SELECT id,true,'LOW','UTC',10000,'USD' FROM p RETURNING project_id)
    INSERT INTO monitored_deployment(project_id,name,environment,application_id,last_ingested_at) SELECT project_id,'b','PRODUCTION','bench-y',now() FROM c`);
  const year = "FROM monitored_deployment d, generate_series(0,364) n, generate_series(1,8) m WHERE d.application_id='bench-y'";
  await pool.query(`INSERT INTO ai_usage_daily(deployment_id,project_id,environment,day,provider,model,feature,intent,currency,calls,succeeded,failed,retries,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,reasoning_tokens,cost_pico,reported_pico,partial_calls,unpriced_calls,missing_usage_calls,duration_calls,duration_ms_sum,duration_ms_max) SELECT d.id,d.project_id,'PRODUCTION',current_date-n,'anthropic','m-'||m,'chat','i-'||m,'USD',10,10,0,0,100,100,0,0,0,1000,0,0,0,0,10,100,50 ${year} ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO ai_activity_daily(deployment_id,project_id,environment,day,feature,intent,interactions,workflows,workflows_completed,workflows_failed,workflows_handed_off,escalations,feature_uses) SELECT d.id,d.project_id,'PRODUCTION',current_date-n,'chat','i-'||m,10,5,4,1,0,0,5 ${year} ON CONFLICT DO NOTHING`);
  for (const table of ["ai_usage_daily", "ai_activity_daily", "ai_usage_event"]) await pool.query(`ANALYZE ${table}`);
  const { overview, analytics } = await import("@/lib/telemetry/reporting"), boss = { id: user, name: "Bench", email: "bench@example.com", role: "ADMIN" as const };
  const timed = async (work: () => Promise<unknown>) => { await work(); const list: number[] = []; for (let i = 0; i < 10; i++) list.push((await ms(work)).ms); return { p50: pct(list, 0.5), p95: pct(list, 0.95) }; };
  const q = (query: string) => new URLSearchParams(query), everything = await ms(() => overview(boss, q("range=30d")));
  console.log("screens, ms", {
    totalRows: (await pool.query(`SELECT count(*)::int AS n FROM ai_usage_daily`)).rows[0].n, projects: everything.value.rows.length, answerKB: Math.round(JSON.stringify(everything.value).length / 1024),
    all30d: await timed(() => overview(boss, q("range=30d"))), allYear: await timed(() => overview(boss, q(`range=custom&from=${new Date(Date.now() - 364 * 86_400_000).toISOString().slice(0, 10)}&to=${new Date().toISOString().slice(0, 10)}`))),
    project100k: await timed(() => analytics(b.projectId, q("range=30d"), true)),
  });
  const shown = (await analytics(b.projectId, q("range=30d"), true))!.usage!, raw = await ms(() => pool.query(`SELECT count(*)::int AS calls, sum(input_tokens+output_tokens+cache_read_tokens)::int AS tokens, sum(cost_pico)::text AS cost FROM ai_usage_event WHERE deployment_id=$1 AND type='model.call'`, [b.deploymentId]));
  await aggregateDeployment(b.deploymentId);
  const same = shown.calls === raw.value.rows[0].calls && shown.tokens === raw.value.rows[0].tokens && shown.cost![0].pico === raw.value.rows[0].cost;
  console.log("totals against events", { calls: shown.calls, same, rawScanMs: raw.ms });
  if (!same) process.exitCode = 1;

  /* 4. the same work at three sizes: intake, totals, one project's page with its number of queries */
  let queries = 0; const direct = pool.query.bind(pool) as (...a: unknown[]) => unknown; (pool as unknown as { query: unknown }).query = (...a: unknown[]) => { queries++; return direct(...a); };
  for (const size of [1000, 10_000, 100_000]) {
    const c = await app(), intake = await ms(async () => { for (let i = 0; i < size; i += 500) await ingest(c, Array.from({ length: 500 }, (_, k) => event(i + k))); }), totals = await ms(() => aggregateDeployment(c.deploymentId));
    const open = () => analytics(c.projectId, q("range=30d"), true); queries = 0; await open(); const perPage = queries, page = await timed(open);
    console.log("size", { events: size, intakeMs: intake.ms, perSecond: Math.round(size / (intake.ms / 1000)), totalsMs: totals.ms, page, queriesPerPage: perPage });
  }
  queries = 0; await overview(boss, q("range=30d")); console.log("queries for the overview", queries);

  /* 5. what the SDK costs the client's application, with a server that answers at once */
  const { createGameplanTelemetry } = await import("@/packages/ai-telemetry/src/index");
  const telemetry = createGameplanTelemetry({ endpoint: "https://bench.test/api/telemetry/v1", apiKey: "bench", delivery: "buffered", maxQueue: 20_000, flushAt: 100_000, fetch: (async (_u: unknown, init: RequestInit) => Response.json({ results: (JSON.parse(String(init.body)).events as unknown[]).map((_, index) => ({ index, status: "accepted" })) })) as typeof fetch });
  const call = { provider: "anthropic", model: "claude-haiku-5-5", tokens: { input: 900, output: 100 }, outcome: "success" as const }, each: number[] = []; globalThis.gc?.(); const heap = process.memoryUsage().heapUsed;
  for (let i = 0; i < 10_000; i++) { const t = performance.now(); await telemetry.recordModelCall(call); each.push(performance.now() - t); }
  const grown = process.memoryUsage().heapUsed - heap, flushed = await ms(() => telemetry.flush());
  console.log("SDK", { recordP50us: Math.round(pct(each, 0.5) * 1000), recordP95us: Math.round(pct(each, 0.95) * 1000), recordMaxMs: Math.round(Math.max(...each) * 10) / 10, heapMBfor10kWaiting: Math.round(grown / 1e5) / 10, flush10kMs: flushed.ms, remaining: flushed.value.remaining });
  await pool.end();
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
