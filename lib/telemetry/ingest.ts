import { pool } from "@/lib/db";
import { transaction } from "@/lib/project-writes";
import { digestOf, prefixOf, sameDigest, sessionDigest, type Environment } from "@/lib/telemetry/keys";
import { loadPrices, priceCall, type PriceBook } from "@/lib/telemetry/pricing";
import { validateEvent, type BatchResult, type ModelCallEvent, type TelemetryEvent } from "@/packages/ai-telemetry/src/contract";

/**
 * Takes in events from clients' applications. Who is sending is decided by the key alone: an event has no field for a
 * project, a deployment or an environment. Storing is the only work done while the sender waits; totals are made later
 * by the worker (aggregate.ts).
 */
export type Sender = { credentialId: string; deploymentId: string; projectId: string; environment: Environment; timezone: string; categories: Set<string> };
export type Refused = { status: 401 | 403; code: "invalid_key" | "monitoring_off" };

/** Finds the deployment behind a key. A wrong, expired and revoked key get the same answer. */
export async function authenticate(authorization: string | null): Promise<Sender | Refused> {
  const key = /^Bearer (\S{1,200})$/.exec(authorization ?? "")?.[1] ?? "", prefix = prefixOf(key), invalid: Refused = { status: 401, code: "invalid_key" };
  if (!prefix) return invalid;
  const { rows } = await pool.query<{ id: string; key_digest: string; live: boolean; deployment_id: string; project_id: string; environment: Environment; monitoring: string; uses_ai: boolean | null; archived: boolean; project_timezone: string | null; categories: string[] | null }>(
    `SELECT c.id::text, c.key_digest, (c.revoked_at IS NULL AND (c.expires_at IS NULL OR c.expires_at > now())) AS live, d.id::text AS deployment_id, d.project_id::text, d.environment, d.monitoring, a.uses_ai, p.archived, a.timezone AS project_timezone,
            (SELECT json_agg(k.kind || ':' || k.code) FROM project_ai_category k WHERE k.project_id=d.project_id) AS categories
       FROM deployment_credential c JOIN monitored_deployment d ON d.id=c.deployment_id JOIN project p ON p.id=d.project_id LEFT JOIN project_ai_config a ON a.project_id=d.project_id WHERE c.key_prefix=$1`, [prefix]);
  const r = rows[0];
  if (!r || !sameDigest(r.key_digest, digestOf(key))) return invalid;
  if (!r.live) { await noteRefusal(r.deployment_id, "key_inactive"); return invalid; }
  // the delivery status of the project plays no part: an application goes on reporting long after its delivery. But nobody
  // can open an archived project to take its keys back, so they rest until it is restored
  if (r.monitoring !== "ACTIVE" || !r.uses_ai || r.archived) return { status: 403, code: "monitoring_off" };
  return { credentialId: r.id, deploymentId: r.deployment_id, projectId: r.project_id, environment: r.environment, timezone: r.project_timezone!, categories: new Set(r.categories ?? []) };
}

/** Shown on the project page, so a wrong integration is noticed. At most once a minute per reason, and never a value that was sent. */
export async function noteRefusal(deploymentId: string, reason: string) {
  await pool.query(`UPDATE monitored_deployment SET last_refused_at=now(), last_refusal=$2 WHERE id=$1 AND (last_refused_at IS NULL OR last_refused_at < now() - interval '1 minute' OR last_refusal IS DISTINCT FROM $2)`, [deploymentId, reason.slice(0, 80)]);
}

const formats = new Map<string, Intl.DateTimeFormat>();
/** The calendar day of a moment in a time zone, as YYYY-MM-DD. */
export function dayIn(timeZone: string, at: string | number | Date) {
  let f = formats.get(timeZone);
  if (!f) formats.set(timeZone, f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }));
  return f.format(new Date(at));
}

/** Only a scrambled form of the application's own references is kept: whatever somebody puts in them can't be read here. */
const reference = (deploymentId: string, kind: string, id: string | undefined) => (id === undefined ? null : sessionDigest(deploymentId, `${kind}:${id}`));

export const UNLISTED = "unlisted";
/** "other" is always allowed. A name that isn't on the project's list is not stored, only the fact that there was one. */
const listed = (sender: Sender, kind: "FEATURE" | "INTENT", code: string | undefined) => (code === undefined ? null : code === "other" || sender.categories.has(`${kind}:${code}`) ? code : UNLISTED);

const INSERT = `INSERT INTO ai_usage_event(deployment_id,event_id,type,occurred_at,day,workflow_id,interaction_id,session_digest,feature,intent,provider,model,model_version,provider_request_id,billing_tier,regional,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,cache_write_long_tokens,reasoning_tokens,units,duration_ms,outcome,error_category,retry_of,cost_basis,cost_pico,cost_currency,price_id,price_checked_at)
  SELECT $1::uuid, r.* FROM jsonb_to_recordset($2::jsonb) AS r(event_id text,type text,occurred_at timestamptz,day date,workflow_id text,interaction_id text,session_digest text,feature text,intent text,provider text,model text,model_version text,provider_request_id text,billing_tier text,regional boolean,input_tokens bigint,output_tokens bigint,cache_read_tokens bigint,cache_write_tokens bigint,cache_write_long_tokens bigint,reasoning_tokens bigint,units jsonb,duration_ms integer,outcome text,error_category text,retry_of text,cost_basis text,cost_pico bigint,cost_currency text,price_id bigint,price_checked_at timestamptz)
  ORDER BY r.event_id ON CONFLICT DO NOTHING RETURNING event_id`;

type Row = { event: TelemetryEvent; index: number; day: string; feature: string | null; intent: string | null };
type Flow = { workflow_id: string; first_at: string; day: string; last_at: string; feature: string | null; intent: string | null; state: string; ended_at: string | null; error_category: string | null; handed_off: boolean };

/** One line per workflow for the events that were really new, so the same batch sent twice changes nothing. */
function workflowsOf(deploymentId: string, rows: Row[]): Flow[] {
  const flows = new Map<string, Flow>();
  // two endings at the same moment: failed counts, in whatever order they arrive
  for (const { event: e, day, feature, intent } of [...rows].sort((a, b) => a.event.occurredAt.localeCompare(b.event.occurredAt) || Number(a.event.type === "workflow.failed") - Number(b.event.type === "workflow.failed"))) {
    if (!e.workflowId) continue;
    const f: Flow = flows.get(e.workflowId) ?? { workflow_id: reference(deploymentId, "workflow", e.workflowId)!, first_at: e.occurredAt, day, last_at: e.occurredAt, feature: null, intent: null, state: "OPEN", ended_at: null, error_category: null, handed_off: false };
    f.last_at = e.occurredAt; f.feature ??= feature; f.intent ??= intent;
    if (e.type === "workflow.completed" || e.type === "workflow.failed") { f.state = e.type === "workflow.completed" ? "COMPLETED" : "FAILED"; f.ended_at = e.occurredAt; f.error_category = e.errorCategory ?? null; }
    if (e.type === "human.escalation") f.handed_off = true;
    flows.set(e.workflowId, f);
  }
  return [...flows.values()].sort((a, b) => (a.workflow_id < b.workflow_id ? -1 : 1)); // one order for everyone: no deadlocks
}
const LATER_END = `(excluded.ended_at IS NOT NULL AND (w.ended_at IS NULL OR excluded.ended_at > w.ended_at OR (excluded.ended_at = w.ended_at AND excluded.state='FAILED')))`, EARLIER = `excluded.first_at < w.first_at`;
const WORKFLOWS = `INSERT INTO ai_workflow AS w(deployment_id,workflow_id,first_at,day,last_at,feature,intent,state,ended_at,error_category,handed_off)
  SELECT $1::uuid, r.* FROM jsonb_to_recordset($2::jsonb) AS r(workflow_id text,first_at timestamptz,day date,last_at timestamptz,feature text,intent text,state text,ended_at timestamptz,error_category text,handed_off boolean) ORDER BY r.workflow_id
  ON CONFLICT(deployment_id,workflow_id) DO UPDATE SET
    moved_from=CASE WHEN ${EARLIER} AND excluded.day <> w.day THEN w.day END, day=CASE WHEN ${EARLIER} THEN excluded.day ELSE w.day END, first_at=LEAST(w.first_at,excluded.first_at), last_at=GREATEST(w.last_at,excluded.last_at),
    feature=CASE WHEN ${EARLIER} THEN COALESCE(excluded.feature,w.feature) ELSE COALESCE(w.feature,excluded.feature) END, intent=CASE WHEN ${EARLIER} THEN COALESCE(excluded.intent,w.intent) ELSE COALESCE(w.intent,excluded.intent) END,
    state=CASE WHEN ${LATER_END} THEN excluded.state ELSE w.state END, error_category=CASE WHEN ${LATER_END} THEN excluded.error_category ELSE w.error_category END, ended_at=GREATEST(w.ended_at,excluded.ended_at), handed_off=w.handed_off OR excluded.handed_off
  RETURNING day::text AS day, moved_from::text AS moved_from`;

/** Names of models stay for good in the daily totals. So there are at most this many per application, the rest is "other". */
export const MAX_MODELS = 100;
const models = new Map<string, Set<string>>();
async function nameModels(deploymentId: string, rows: Row[]) {
  let known = models.get(deploymentId);
  if (!known) models.set(deploymentId, known = new Set((await pool.query<{ name: string }>(`SELECT DISTINCT provider || chr(10) || model AS name FROM ai_usage_daily WHERE deployment_id=$1`, [deploymentId])).rows.map((r) => r.name)));
  const names = new Map<string, { provider: string; model: string }>();
  for (const { event: e } of rows) {
    if (e.type !== "model.call") continue;
    const name = `${e.provider}\n${e.model}`;
    // nine digits in a row are an account or phone number, not a model
    if (!/\d{9}/.test(e.model) && (known.has(name) || known.size < MAX_MODELS)) { known.add(name); names.set(name, { provider: e.provider, model: e.model }); }
    else names.set(name, { provider: known.size < MAX_MODELS ? e.provider : "other", model: "other" });
  }
  return names;
}

const callColumns = (deploymentId: string, e: ModelCallEvent, prices: PriceBook, names: Map<string, { provider: string; model: string }>) => {
  const cost = priceCall(prices, e, e.occurredAt), t = e.tokens;
  return {
    ...names.get(`${e.provider}\n${e.model}`)!, model_version: e.modelVersion && !/\d{9}/.test(e.modelVersion) ? e.modelVersion : null, provider_request_id: answerId(deploymentId, e),
    billing_tier: e.billing?.tier ?? "standard", regional: e.billing?.regional ?? null,
    input_tokens: t.input, output_tokens: t.output, cache_read_tokens: t.cacheRead ?? null, cache_write_tokens: t.cacheWrite ?? null, cache_write_long_tokens: t.cacheWriteLong ?? null, reasoning_tokens: t.reasoning ?? null,
    units: e.units ?? null, outcome: e.outcome, retry_of: reference(deploymentId, "event", e.retryOf),
    cost_basis: cost.basis, cost_pico: cost.pico === null ? null : String(cost.pico), cost_currency: cost.currency, price_id: cost.priceId, price_checked_at: prices.loadedAt,
  };
};

/** Some servers number their answers ("chatcmpl-123") and begin again: only an id long enough to be unique tells two reports of one answer. */
const answerId = (deploymentId: string, e: ModelCallEvent) => (e.providerRequestId && e.providerRequestId.length >= 16 ? reference(deploymentId, "answer", e.providerRequestId) : null);

/** Two batches with the same events can wait for each other; PostgreSQL stops one, which then simply runs again. */
async function withRetry<T>(work: () => Promise<T>, tries = 3): Promise<T> {
  try { return await work(); } catch (error) { if (tries > 1 && ["40P01", "40001"].includes(String((error as { code?: string }).code))) return withRetry(work, tries - 1); throw error; }
}

/** Stores a batch. Each event gets its own answer: one bad event never holds up the others. */
export async function ingest(sender: Sender, raw: unknown[], now = Date.now()): Promise<BatchResult> {
  const results: BatchResult["results"] = [], rows: Row[] = [], seen = new Set<string>();
  raw.forEach((value, index) => {
    const checked = validateEvent(value, now);
    // a refused event is named only if its id is safe to repeat
    const id = (value as { eventId?: unknown } | null)?.eventId, eventId = checked.ok ? checked.event.eventId : typeof id === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(id) ? id : null;
    if (!checked.ok) { results[index] = { index, eventId, status: "rejected", ...checked.rejection }; return; }
    const { event } = checked, feature = listed(sender, "FEATURE", event.feature), intent = listed(sender, "INTENT", event.intent);
    const warnings = [...(feature === UNLISTED ? ["unlisted_feature" as const] : []), ...(intent === UNLISTED ? ["unlisted_intent" as const] : [])];
    results[index] = { index, eventId, status: seen.has(event.eventId) ? "duplicate" : "accepted", ...(warnings.length ? { warnings } : {}) };
    if (!seen.has(event.eventId)) rows.push({ event, index, day: dayIn(sender.timezone, event.occurredAt), feature, intent });
    seen.add(event.eventId);
  });

  // of two reports of the same answer the complete one counts, whichever comes first
  const eventRef = (e: TelemetryEvent) => reference(sender.deploymentId, "event", e.eventId)!, answerOf = (e: ModelCallEvent) => `${e.provider}\n${answerId(sender.deploymentId, e)}`;
  const answers = new Map(rows.flatMap(({ event: e }) => (e.type === "model.call" && answerId(sender.deploymentId, e) && (e.reportedCost || (e.tokens.input !== null && e.tokens.output !== null)) ? [[answerOf(e), e.eventId] as const] : [])));
  for (let i = rows.length - 1; i >= 0; i--) { const e = rows[i].event; if (e.type === "model.call" && answerId(sender.deploymentId, e) && answers.has(answerOf(e)) && !e.reportedCost && (e.tokens.input === null || e.tokens.output === null)) { results[rows[i].index].status = "duplicate"; rows.splice(i, 1); } }

  if (rows.length) {
    const prices = await loadPrices(), names = await nameModels(sender.deploymentId, rows);
    const payload = JSON.stringify(rows.map(({ event: e, day, feature, intent }) => ({
      event_id: eventRef(e), type: e.type, occurred_at: e.occurredAt, day, workflow_id: reference(sender.deploymentId, "workflow", e.workflowId), interaction_id: reference(sender.deploymentId, "interaction", e.interactionId), session_digest: e.sessionRef ? sessionDigest(sender.deploymentId, e.sessionRef) : null,
      feature, intent, duration_ms: e.durationMs ?? null, error_category: e.errorCategory ?? null, ...(e.type === "model.call" ? callColumns(sender.deploymentId, e, prices, names) : {}),
    })));
    const stored = await withRetry(() => transaction(async (client) => {
      const replaced = answers.size ? (await client.query<{ day: string }>(`DELETE FROM ai_usage_event WHERE deployment_id=$1 AND cost_basis='MISSING_USAGE' AND provider=ANY(SELECT split_part(x, chr(10), 1) FROM unnest($2::text[]) x) AND provider_request_id IS NOT NULL AND (provider || chr(10) || provider_request_id)=ANY($2::text[]) AND provider_request_id=ANY($3::text[]) RETURNING day::text AS day`, [sender.deploymentId, [...answers.keys()], [...answers.keys()].map((a) => a.split("\n")[1])])).rows : [];
      const inserted = new Set((await client.query<{ event_id: string }>(INSERT, [sender.deploymentId, payload])).rows.map((r) => r.event_id));
      const fresh = rows.filter((r) => inserted.has(eventRef(r.event)));
      const days = new Set([...fresh, ...replaced].map((r) => r.day)), flows = workflowsOf(sender.deploymentId, fresh);
      if (flows.length) for (const f of (await client.query<{ day: string; moved_from: string | null }>(WORKFLOWS, [sender.deploymentId, JSON.stringify(flows)])).rows) { days.add(f.day); if (f.moved_from) days.add(f.moved_from); }
      // the same transaction: an event without a mark for its day, or a mark without its event, can't exist
      if (days.size) await client.query(`INSERT INTO ai_usage_pending(deployment_id,day) SELECT $1::uuid, d::date FROM unnest($2::text[]) d`, [sender.deploymentId, [...days]]);
      return inserted;
    }));
    for (const r of rows) if (!stored.has(eventRef(r.event))) results[r.index].status = "duplicate";
    // after the commit and not more than every ten seconds: many requests at once must not queue up for this one row
    const last = rows.reduce((m, r) => (r.event.occurredAt > m ? r.event.occurredAt : m), "");
    await pool.query(`UPDATE monitored_deployment SET last_ingested_at=now(), last_event_at=GREATEST(last_event_at,$2::timestamptz) WHERE id=$1 AND (last_ingested_at IS NULL OR last_ingested_at < now() - interval '10 seconds' OR last_event_at < $2::timestamptz - interval '1 minute')`, [sender.deploymentId, last]);
    await pool.query(`UPDATE deployment_credential SET last_used_at=now() WHERE id=$1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`, [sender.credentialId]);
  }
  const bad = results.find((r) => r.status === "rejected");
  if (bad) await noteRefusal(sender.deploymentId, `${bad.code}${bad.field && bad.code !== "unknown_field" ? `:${bad.field}` : ""}`);
  const n = (status: string) => results.filter((r) => r.status === status).length;
  return { accepted: n("accepted"), duplicates: n("duplicate"), rejected: n("rejected"), results };
}
