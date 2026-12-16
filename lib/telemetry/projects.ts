import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { ADMIN_TIME_ZONE } from "@/lib/format";
import { lockProject, log, optional, pick, projectId, ProjectError, required, transaction } from "@/lib/project-writes";
import { AI_STATUSES, COMPLEXITIES, MAX_CATEGORIES, parseCategories, RETENTION, type AiStatus, type Complexity } from "@/lib/telemetry/classification";
import { DEFAULT_THRESHOLDS } from "@/lib/telemetry/metrics";
import { createKey, ENVIRONMENTS, type Environment } from "@/lib/telemetry/keys";

/**
 * A project's AI classification, the applications that report for it, and their keys. Access is checked by the routes:
 * reading needs project access, changing needs edit rights, and the money budget needs finance access.
 */

/* ───────────── classification ───────────── */

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], message: string): T => { if (!allowed.includes(value as T)) throw new ProjectError(message); return value as T; };
/** yes, no, or null for "nobody has decided". */
function yesNo(value: unknown): boolean | null {
  if (value === undefined || value === null || value === "") return null;
  if (value === true || value === "yes") return true;
  if (value === false || value === "no") return false;
  throw new ProjectError("Say yes or no to whether the project uses AI.");
}
export function timezone(value: unknown): string {
  // an offset such as "+02:00" also passes Intl, but knows nothing of summer time
  if (typeof value !== "string" || value.length > 64 || !/^[A-Za-z]/.test(value)) throw new ProjectError("Choose a time zone, such as Africa/Cairo.");
  try { return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone; } catch { throw new ProjectError("Choose a time zone, such as Africa/Cairo."); }
}

export type Classification = { usesAi: boolean; complexity: Complexity | null; explanation: string };
/** The answer given on the New project form; null when it was left open. */
export function parseClassification(input: Record<string, unknown>): Classification | null {
  const usesAi = yesNo(pick(input, "usesAi", "uses_ai"));
  if (usesAi === null) return null;
  const complexity = pick(input, "aiComplexity", "ai_complexity");
  return { usesAi, complexity: usesAi ? oneOf(complexity, COMPLEXITIES, "Choose how complex the AI is: low, medium, high or complex.") : null, explanation: usesAi ? optional(pick(input, "aiExplanation", "ai_explanation"), 1000) ?? "" : "" };
}
/** First answer for a new project, inside the transaction that creates it. */
export async function insertClassification(client: PoolClient, id: string | number, c: Classification, actor: string) {
  await client.query(`INSERT INTO project_ai_config(project_id,uses_ai,complexity,explanation,timezone,classified_by) VALUES($1,$2,$3,$4,$5,$6)`, [id, c.usesAi, c.complexity, c.explanation, ADMIN_TIME_ZONE, actor]);
  await log(client, id, actor, "ai.classified", { usesAi: c.usesAi, complexity: c.complexity });
}

type ConfigRow = { uses_ai: boolean; complexity: Complexity | null; explanation: string; status: AiStatus; monthly_budget_minor: string | null; budget_currency: string | null; monthly_token_budget: string | null; timezone: string; retention_days: number; warn_percent: number; high_percent: number };
const CONFIG = `SELECT uses_ai,complexity,explanation,status,monthly_budget_minor::text,budget_currency,monthly_token_budget::text,timezone,retention_days,warn_percent,high_percent FROM project_ai_config WHERE project_id=$1`;

function wholeNumber(value: unknown, name: string, min: number, max: number) {
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || !/^\d{1,15}$/.test(text) || Number(text) < min || Number(text) > max) throw new ProjectError(`${name} must be a whole number from ${min} to ${max}.`);
  return Number(text);
}
const empty = (value: unknown) => value === null || value === "";

/**
 * Saves the fields that were sent. Turning AI off only stops monitoring and hides the settings: deployments, keys,
 * events and totals stay, and come back when it is turned on again.
 */
export async function saveAiConfig(id: string, input: Record<string, unknown>, actor: string, opts: { finance: boolean }) {
  const valid = projectId(id);
  const money = input.monthlyBudgetMinor !== undefined || input.budgetCurrency !== undefined;
  if (money && !opts.finance) throw new ProjectError("Only people with finance access can change the money budget.", 403);
  await transaction(async (client) => {
    await lockProject(client, valid);
    const before = (await client.query<ConfigRow>(CONFIG, [valid])).rows[0] as ConfigRow | undefined;
    const usesAi = yesNo(input.usesAi) ?? before?.uses_ai;
    if (usesAi === undefined) throw new ProjectError("First say whether the project uses AI.");
    const next: ConfigRow = before ? { ...before } : { uses_ai: usesAi, complexity: null, explanation: "", status: "PLANNED", monthly_budget_minor: null, budget_currency: null, monthly_token_budget: null, timezone: ADMIN_TIME_ZONE, retention_days: RETENTION.standard, warn_percent: DEFAULT_THRESHOLDS.warn, high_percent: DEFAULT_THRESHOLDS.high };
    next.uses_ai = usesAi;
    next.complexity = usesAi ? oneOf(input.complexity ?? before?.complexity, COMPLEXITIES, "Choose how complex the AI is: low, medium, high or complex.") : null;
    if (input.explanation !== undefined) next.explanation = optional(input.explanation, 1000) ?? "";
    if (input.status !== undefined) next.status = oneOf(input.status, AI_STATUSES, "Invalid AI status.");
    if (input.timezone !== undefined) next.timezone = timezone(input.timezone);
    if (input.retentionDays !== undefined) next.retention_days = wholeNumber(input.retentionDays, "Days to keep events", RETENTION.min, RETENTION.max);
    if (input.monthlyTokenBudget !== undefined) next.monthly_token_budget = empty(input.monthlyTokenBudget) ? null : String(wholeNumber(input.monthlyTokenBudget, "The token budget", 1, 999_999_999_999_999));
    if (input.warnPercent !== undefined) next.warn_percent = wholeNumber(input.warnPercent, "The first warning", 1, 98);
    if (input.highPercent !== undefined) next.high_percent = wholeNumber(input.highPercent, "The second warning", 2, 99);
    if (next.warn_percent >= next.high_percent) throw new ProjectError("The second warning must come after the first.");
    if (money) {
      const amount = input.monthlyBudgetMinor === undefined ? next.monthly_budget_minor : input.monthlyBudgetMinor;
      if (empty(amount)) { next.monthly_budget_minor = null; next.budget_currency = null; }
      else {
        const currency = String(input.budgetCurrency ?? next.budget_currency ?? "").trim().toUpperCase();
        if (!/^[A-Z]{3}$/.test(currency)) throw new ProjectError("Use a 3-letter currency code, such as USD.");
        next.monthly_budget_minor = String(wholeNumber(amount, "The budget", 1, 999_999_999_999)); next.budget_currency = currency;
      }
    }
    await client.query(`INSERT INTO project_ai_config(project_id,uses_ai,complexity,explanation,status,monthly_budget_minor,budget_currency,monthly_token_budget,timezone,retention_days,classified_by,warn_percent,high_percent) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      ON CONFLICT(project_id) DO UPDATE SET uses_ai=excluded.uses_ai,complexity=excluded.complexity,explanation=excluded.explanation,status=excluded.status,monthly_budget_minor=excluded.monthly_budget_minor,budget_currency=excluded.budget_currency,monthly_token_budget=excluded.monthly_token_budget,
        timezone=excluded.timezone,retention_days=excluded.retention_days,warn_percent=excluded.warn_percent,high_percent=excluded.high_percent,updated_at=now(),alerts_checked_at=NULL,
        classified_by=CASE WHEN (project_ai_config.uses_ai,project_ai_config.complexity) IS DISTINCT FROM (excluded.uses_ai,excluded.complexity) THEN excluded.classified_by ELSE project_ai_config.classified_by END,
        classified_at=CASE WHEN (project_ai_config.uses_ai,project_ai_config.complexity) IS DISTINCT FROM (excluded.uses_ai,excluded.complexity) THEN now() ELSE project_ai_config.classified_at END`,
      [valid, next.uses_ai, next.complexity, next.explanation, next.status, next.monthly_budget_minor, next.budget_currency, next.monthly_token_budget, next.timezone, next.retention_days, actor, next.warn_percent, next.high_percent]);
    for (const [kind, value] of [["FEATURE", input.features], ["INTENT", input.intents]] as const) if (value !== undefined) await saveCategories(client, valid, kind, value);
    if (!before || before.uses_ai !== next.uses_ai || before.complexity !== next.complexity) await log(client, valid, actor, "ai.classified", { usesAi: next.uses_ai, complexity: next.complexity });
    // names of fields only: the activity list is open to people without finance access
    else await log(client, valid, actor, "ai.settings_changed", { fields: Object.keys(input).filter((k) => SETTINGS.includes(k)) });
  });
}
const SETTINGS = ["explanation", "status", "timezone", "retentionDays", "monthlyTokenBudget", "monthlyBudgetMinor", "warnPercent", "highPercent", "features", "intents"];

async function saveCategories(client: PoolClient, id: string, kind: "FEATURE" | "INTENT", value: unknown) {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) throw new ProjectError("Send feature and intent names as a list.");
  const { codes, bad } = parseCategories(value.join("\n"));
  if (bad.length) throw new ProjectError(`This name can't be used: ${bad[0].slice(0, 60)}. Use 2 to 48 letters, numbers and underscores, starting with a letter.`);
  if (codes.length > MAX_CATEGORIES) throw new ProjectError(`At most ${MAX_CATEGORIES} names.`);
  await client.query(`DELETE FROM project_ai_category WHERE project_id=$1 AND kind=$2 AND NOT (code=ANY($3::text[]))`, [id, kind, codes]);
  for (const code of codes) await client.query(`INSERT INTO project_ai_category(project_id,kind,code) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [id, kind, code]);
}

/* ───────────── deployments and keys ───────────── */

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_DEPLOYMENTS = 50;
const httpsUrl = (value: unknown) => { const text = optional(value, 500); if (!text) return null; try { const u = new URL(text); if ((u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password) return u.href; } catch { /* below */ } throw new ProjectError("Use a full address starting with https://."); };

async function lockDeployment(client: PoolClient, project: string, id: string) {
  if (!UUID.test(id)) throw new ProjectError("Deployment not found.", 404);
  const found = await client.query<{ name: string; environment: Environment; monitoring: string }>(`SELECT d.name,d.environment,d.monitoring FROM monitored_deployment d JOIN project p ON p.id=d.project_id AND p.archived=false WHERE d.id=$1 AND d.project_id=$2 FOR UPDATE OF d`, [id, project]);
  if (!found.rows[0]) throw new ProjectError("Deployment not found.", 404);
  return found.rows[0];
}

export async function addDeployment(id: string, input: Record<string, unknown>, actor: string): Promise<string> {
  const valid = projectId(id), name = required(input.name, "Name", 80), environment = oneOf(input.environment, ENVIRONMENTS, "Choose production, staging or development.");
  const app = required(input.applicationId, "Application ID", 60).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,59}$/.test(app)) throw new ProjectError("The application ID may have letters, numbers and hyphens, such as clinic-chatbot.");
  const zone = empty(input.timezone) || input.timezone === undefined ? null : timezone(input.timezone), url = httpsUrl(input.url);
  try {
    return await transaction(async (client) => {
      await lockProject(client, valid);
      const config = (await client.query<{ uses_ai: boolean }>(`SELECT uses_ai FROM project_ai_config WHERE project_id=$1`, [valid])).rows[0];
      if (!config?.uses_ai) throw new ProjectError("First mark the project as one that uses AI.", 409);
      if ((await client.query(`SELECT 1 FROM monitored_deployment WHERE project_id=$1`, [valid])).rows.length >= MAX_DEPLOYMENTS) throw new ProjectError(`At most ${MAX_DEPLOYMENTS} deployments per project.`, 409);
      const { rows } = await client.query<{ id: string }>(`INSERT INTO monitored_deployment(project_id,name,environment,application_id,url,timezone,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id::text`, [valid, name, environment, app, url, zone, actor]);
      await log(client, valid, actor, "ai.deployment_added", { name, environment });
      return rows[0].id;
    });
  } catch (error) { if ((error as { code?: string }).code === "23505") throw new ProjectError("This application is already registered for that environment.", 409); throw error; }
}

/** Name, address, status and monitoring. Never the environment or the application: past usage is filed under them. */
export async function updateDeployment(project: string, id: string, input: Record<string, unknown>, actor: string) {
  const valid = projectId(project);
  await transaction(async (client) => {
    const d = await lockDeployment(client, valid, id);
    const next: Record<string, unknown> = {};
    if (input.name !== undefined) next.name = required(input.name, "Name", 80);
    if (input.url !== undefined) next.url = httpsUrl(input.url);
    if (input.timezone !== undefined) next.timezone = empty(input.timezone) ? null : timezone(input.timezone);
    if (input.serviceStatus !== undefined) next.service_status = oneOf(input.serviceStatus, ["PLANNED", "RUNNING", "STOPPED"], "Invalid status.");
    if (input.monitoring !== undefined) next.monitoring = oneOf(input.monitoring, ["ACTIVE", "PAUSED", "ENDED"], "Invalid monitoring state.");
    const columns = Object.keys(next);
    if (!columns.length) return;
    await client.query(`UPDATE monitored_deployment SET ${columns.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_at=now() WHERE id=$1`, [id, ...Object.values(next)]);
    // ending is final for the keys: starting again needs a new one
    if (next.monitoring === "ENDED" && d.monitoring !== "ENDED") await client.query(`UPDATE deployment_credential SET revoked_at=now(),revoked_by=$2 WHERE deployment_id=$1 AND revoked_at IS NULL`, [id, actor]);
    if (next.monitoring && next.monitoring !== d.monitoring) await log(client, valid, actor, "ai.monitoring_changed", { name: d.name, environment: d.environment, from: d.monitoring, to: next.monitoring });
    else await log(client, valid, actor, "ai.deployment_updated", { name: d.name, environment: d.environment });
  });
}

const MAX_OVERLAP_HOURS = 168;
/**
 * A new key, returned once. Keys that still work stop after `overlapHours`, so the application can be moved to the new
 * key without missing anything; 0 stops them at once.
 */
export async function issueKey(project: string, id: string, input: Record<string, unknown>, actor: string): Promise<{ key: string; prefix: string }> {
  const valid = projectId(project), overlap = wholeNumber(input.overlapHours ?? 24, "Hours the old key keeps working", 0, MAX_OVERLAP_HOURS);
  return transaction(async (client) => {
    const d = await lockDeployment(client, valid, id);
    if (d.monitoring === "ENDED") throw new ProjectError("Monitoring has ended for this deployment. Turn it on first.", 409);
    const { key, prefix, digest } = createKey(d.environment);
    const old = await client.query(`UPDATE deployment_credential SET expires_at=LEAST(expires_at, now() + make_interval(hours => $2)) WHERE deployment_id=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`, [id, overlap]);
    await client.query(`INSERT INTO deployment_credential(deployment_id,key_prefix,key_digest,created_by) VALUES($1,$2,$3,$4)`, [id, prefix, digest, actor]);
    if (old.rowCount) await client.query(`UPDATE monitored_deployment SET last_rotated_at=now() WHERE id=$1`, [id]);
    await log(client, valid, actor, old.rowCount ? "ai.key_rotated" : "ai.key_created", { name: d.name, environment: d.environment, key: prefix });
    return { key, prefix };
  });
}
/** The key stops working with the next request. */
export async function revokeKey(project: string, id: string, keyId: string, actor: string) {
  const valid = projectId(project);
  await transaction(async (client) => {
    const d = await lockDeployment(client, valid, id);
    const { rows } = /^\d{1,18}$/.test(keyId) ? await client.query<{ key_prefix: string }>(`UPDATE deployment_credential SET revoked_at=now(),revoked_by=$3 WHERE id=$1 AND deployment_id=$2 AND revoked_at IS NULL RETURNING key_prefix`, [keyId, id, actor]) : { rows: [] };
    if (!rows[0]) throw new ProjectError("Key not found, or already revoked.", 404);
    await log(client, valid, actor, "ai.key_revoked", { name: d.name, environment: d.environment, key: rows[0].key_prefix });
  });
}

/* ───────────── reading ───────────── */

export type KeyView = { id: string; prefix: string; created_at: string; last_used_at: string | null; expires_at: string | null; state: "ACTIVE" | "EXPIRING" | "EXPIRED" | "REVOKED" };
export type DeploymentView = {
  id: string; name: string; environment: Environment; application_id: string; url: string | null; timezone: string | null; service_status: "PLANNED" | "RUNNING" | "STOPPED"; monitoring: "ACTIVE" | "PAUSED" | "ENDED";
  created_at: string; last_event_at: string | null; last_ingested_at: string | null; last_refused_at: string | null; last_refusal: string | null; last_rotated_at: string | null; keys: KeyView[];
};
export type AiView = {
  /** null: nobody has answered yet */
  config: { uses_ai: boolean; complexity: Complexity | null; explanation: string; status: AiStatus; monthly_token_budget: string | null; timezone: string; retention_days: number; warn_percent: number; high_percent: number; classified_at: string; classified_by: string | null } | null;
  /** null for people without finance access, whether or not there is a budget */
  budget: { minor: string | null; currency: string | null } | null;
  features: string[]; intents: string[]; deployments: DeploymentView[];
  /** what an imported project plan said, until somebody answers */
  suggestion: { uses_ai: boolean; complexity: Complexity | null; reason: string; intents: string[] } | null;
  can_edit: boolean; can_finance: boolean; default_timezone: string;
};
const iso = (value: unknown) => (value ? new Date(value as string).toISOString() : null);

export async function readAi(id: string, rights: { edit: boolean; finance: boolean }): Promise<AiView> {
  const valid = projectId(id);
  const [config, categories, deployments, keys, plan] = await Promise.all([
    pool.query<ConfigRow & { classified_at: string; classified_by: string | null }>(CONFIG.replace(" FROM project_ai_config", `,classified_at,(SELECT u.name FROM "user" u WHERE u.id=classified_by) AS classified_by FROM project_ai_config`), [valid]),
    pool.query<{ kind: string; code: string }>(`SELECT kind,code FROM project_ai_category WHERE project_id=$1 ORDER BY code`, [valid]),
    pool.query(`SELECT id::text,name,environment,application_id,url,timezone,service_status,monitoring,created_at,last_event_at,last_ingested_at,last_refused_at,last_refusal,last_rotated_at FROM monitored_deployment WHERE project_id=$1 ORDER BY CASE environment WHEN 'PRODUCTION' THEN 0 WHEN 'STAGING' THEN 1 ELSE 2 END, name`, [valid]),
    // which keys exist is for the people who manage them
    rights.edit ? pool.query(`SELECT c.id::text,c.deployment_id::text,c.key_prefix,c.created_at,c.last_used_at,c.expires_at,
        CASE WHEN c.revoked_at IS NOT NULL THEN 'REVOKED' WHEN c.expires_at <= now() THEN 'EXPIRED' WHEN c.expires_at IS NOT NULL THEN 'EXPIRING' ELSE 'ACTIVE' END AS state
      FROM deployment_credential c JOIN monitored_deployment d ON d.id=c.deployment_id WHERE d.project_id=$1 ORDER BY c.id DESC`, [valid]) : { rows: [] },
    pool.query<{ ai: unknown }>(`SELECT proposal->'ai' AS ai FROM project_plan_import WHERE project_id=$1 AND status='APPLIED' ORDER BY revision DESC LIMIT 1`, [valid]),
  ]);
  const c = config.rows[0], ai = plan.rows[0]?.ai as { enabled?: unknown; complexity?: unknown; reason?: unknown; intents?: unknown } | undefined | null;
  const planComplexity = COMPLEXITIES.find((x) => x === String(ai?.complexity ?? "").toUpperCase()) ?? null;
  return {
    config: c ? { uses_ai: c.uses_ai, complexity: c.complexity, explanation: c.explanation, status: c.status, monthly_token_budget: c.monthly_token_budget, timezone: c.timezone, retention_days: c.retention_days, warn_percent: c.warn_percent, high_percent: c.high_percent, classified_at: iso(c.classified_at)!, classified_by: c.classified_by } : null,
    budget: rights.finance ? { minor: c?.monthly_budget_minor ?? null, currency: c?.budget_currency ?? null } : null,
    features: categories.rows.filter((r) => r.kind === "FEATURE").map((r) => r.code), intents: categories.rows.filter((r) => r.kind === "INTENT").map((r) => r.code),
    deployments: deployments.rows.map((d) => ({
      ...d, created_at: iso(d.created_at)!, last_event_at: iso(d.last_event_at), last_ingested_at: iso(d.last_ingested_at), last_refused_at: iso(d.last_refused_at), last_rotated_at: iso(d.last_rotated_at),
      keys: keys.rows.filter((k) => k.deployment_id === d.id).slice(0, 10).map((k) => ({ id: k.id, prefix: k.key_prefix, created_at: iso(k.created_at)!, last_used_at: iso(k.last_used_at), expires_at: iso(k.expires_at), state: k.state })),
    })),
    suggestion: !c && typeof ai?.enabled === "boolean" ? { uses_ai: ai.enabled, complexity: ai.enabled ? planComplexity : null, reason: typeof ai.reason === "string" ? ai.reason : "", intents: Array.isArray(ai.intents) ? parseCategories(ai.intents.filter((x) => typeof x === "string").join("\n")).codes : [] } : null,
    can_edit: rights.edit, can_finance: rights.finance, default_timezone: ADMIN_TIME_ZONE,
  };
}
