import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { notifyProjectMembers, notifyUser, type IntelligenceNotificationKind } from "@/lib/intelligence/notify";
import { transaction } from "@/lib/project-writes";
import { monthStatus, type MonthStatus } from "@/lib/telemetry/budgets";
import { isStale, type DeploymentState, type Level } from "@/lib/telemetry/metrics";

/**
 * Warnings about clients' AI products, in the same bell as everything else. A warning is a row in ai_alert with a unique
 * index, so it is given once per month and level however often the check runs. Nothing here ever stops a client's
 * application: a budget in Gameplan is for knowing, not for switching off.
 */
const EVERY = "15 minutes", BATCH = 20;
/** Unpriced calls matter from this many, and this share of the month's calls, on. */
export const UNPRICED_MIN = 20, UNPRICED_PERCENT = 5;

type Alert = { kind: "BUDGET" | "TOKENS" | "FORECAST" | "UNPRICED" | "STALE"; subject?: string; period: string; level: string; percent?: number | null; title: string };
const KINDS: Record<Alert["kind"], IntelligenceNotificationKind> = { BUDGET: "PRODUCTION_BUDGET", TOKENS: "PRODUCTION_TOKENS", FORECAST: "PRODUCTION_FORECAST", UNPRICED: "PRODUCTION_UNPRICED", STALE: "PRODUCTION_STALE" };
const ABOUT_MONEY: Alert["kind"][] = ["BUDGET", "FORECAST"], ORDER: Level[] = ["WARN", "HIGH", "REACHED", "EXCEEDED"];
const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

/** Stores a warning. False: it was already given. */
async function record(client: PoolClient, projectId: string, a: Omit<Alert, "title">) {
  return Boolean((await client.query(`INSERT INTO ai_alert(project_id,kind,subject,period,level,percent) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [projectId, a.kind, a.subject ?? "", a.period, a.level, a.percent ?? null])).rowCount);
}

/** Passing several levels at once is one message, about the highest. */
async function budgetAlert(client: PoolClient, s: MonthStatus, title: string, kind: "BUDGET" | "TOKENS"): Promise<Alert | null> {
  const view = kind === "BUDGET" ? s.money : s.tokenBudget, passed = view ? ORDER.slice(0, ORDER.indexOf(view.level) + 1) : [];
  // a level that no longer holds: the budget was raised. Forget it, so the same level of the new budget warns again
  await client.query(`UPDATE ai_alert SET cleared_at=now() WHERE project_id=$1 AND kind=$2 AND period=$3 AND cleared_at IS NULL AND NOT (level=ANY($4::text[]))`, [s.projectId, kind, s.month, passed]);
  if (!view) return null;
  let fresh = false;
  for (const level of passed) fresh = await record(client, s.projectId, { kind, period: s.month, level, percent: view.percent });
  if (!fresh) return null; // the highest level was already reported
  const budget = `${monthName(s.month)} ${kind === "BUDGET" ? "AI budget" : "token budget"}`, used = Math.floor(view.percent ?? 100);
  return { kind, period: s.month, level: view.level, title: view.level === "EXCEEDED" ? `${title} is over its ${budget} (${used}%)` : `${title} has used ${used}% of its ${budget}` };
}

/** Checks one project and tells the people concerned. Returns how many warnings were new. */
export async function checkAlerts(projectId: string, now = new Date()): Promise<number> {
  return transaction(async (client) => {
    const project = (await client.query<{ title: string }>(`SELECT title FROM project WHERE id=$1 AND NOT archived FOR UPDATE`, [projectId])).rows[0];
    if (!project) return 0;
    // read under the lock: a slower worker with older figures would take back what another has just recorded
    const current = (await monthStatus([projectId], now, 0, client)).get(projectId), earlier = (await monthStatus([projectId], now, 1, client)).get(projectId);
    if (!current || !earlier) return 0;
    const changed = new Date((await client.query<{ updated_at: string | Date }>(`SELECT updated_at FROM project_ai_config WHERE project_id=$1`, [projectId])).rows[0].updated_at).getTime();
    const alerts: Alert[] = [], { title } = project;
    // events may still arrive for a month that has just ended; but a budget set since then says nothing about that month
    for (const s of now.getTime() - earlier.progress.endMs < 3 * 86_400_000 && changed < earlier.progress.endMs ? [earlier, current] : [current]) for (const kind of ["BUDGET", "TOKENS"] as const) { const a = await budgetAlert(client, s, title, kind); if (a) alerts.push(a); }
    const once = async (a: Alert) => { if (await record(client, projectId, a)) alerts.push(a); };
    const m = current.money;
    // the budget is part of what was warned about: a new one takes the old warning back and may warn again
    const limit = current.budget ? `${current.budget.minor} ${current.budget.currency}` : "";
    await client.query(`UPDATE ai_alert SET cleared_at=now() WHERE project_id=$1 AND kind='FORECAST' AND period=$2 AND cleared_at IS NULL AND subject <> $3`, [projectId, current.month, limit]);
    if (m?.variance && BigInt(m.variance) > BigInt(0) && m.level !== "EXCEEDED") await once({ kind: "FORECAST", subject: limit, period: current.month, level: "OVER", percent: m.percent, title: `${title} is heading over its ${monthName(current.month)} AI budget` });
    if (current.unpriced >= UNPRICED_MIN && current.unpriced * 100 >= current.calls * UNPRICED_PERCENT) await once({ kind: "UNPRICED", period: current.month, level: "SIGNIFICANT", percent: Math.round((1000 * current.unpriced) / current.calls) / 10, title: `${title}: ${current.unpriced.toLocaleString("en-US")} AI calls have no known price` });
    const { rows } = await client.query<Omit<DeploymentState, "last_ingested_at"> & { id: string; name: string; last_ingested_at: string | Date | null }>(`SELECT id::text,name,monitoring,service_status,last_ingested_at FROM monitored_deployment WHERE project_id=$1 AND environment='PRODUCTION'`, [projectId]);
    for (const d of rows) {
      const last = d.last_ingested_at && new Date(d.last_ingested_at).toISOString();
      if (last && isStale({ ...d, last_ingested_at: last }, now.getTime())) await once({ kind: "STALE", subject: d.id, period: last, level: "SILENT", title: `${title}: ${d.name} has stopped sending usage data` });
    }
    for (const a of alerts) {
      const href = `/admin/projects/${projectId}?tab=ai&view=${a.kind === "STALE" ? "setup" : "budgets"}`, money = ABOUT_MONEY.includes(a.kind);
      const told = await notifyProjectMembers(projectId, KINDS[a.kind], a.title, href, { financeOnly: money, editorsOnly: !money, db: client });
      // nobody on the project can act on it: the owners hear it, rather than nobody
      if (!told) for (const o of (await client.query<{ user_id: string }>(`SELECT user_id FROM app_user_role WHERE role='OWNER' AND disabled_at IS NULL`)).rows) await notifyUser(o.user_id, projectId, KINDS[a.kind], a.title, href, client);
    }
    return alerts.length;
  });
}

/** The projects whose turn it is: each at most every 15 minutes, and by one worker. */
export async function checkDueAlerts(): Promise<boolean> {
  const { rows } = await pool.query<{ id: string }>(`UPDATE project_ai_config SET alerts_checked_at=now() WHERE project_id IN (SELECT c.project_id FROM project_ai_config c WHERE c.uses_ai AND (c.alerts_checked_at IS NULL OR c.alerts_checked_at < now() - $1::interval)
      AND EXISTS (SELECT 1 FROM project p WHERE p.id=c.project_id AND NOT p.archived) AND EXISTS (SELECT 1 FROM monitored_deployment d WHERE d.project_id=c.project_id AND d.last_ingested_at IS NOT NULL) ORDER BY c.alerts_checked_at NULLS FIRST LIMIT $2 FOR UPDATE OF c SKIP LOCKED) RETURNING project_id::text AS id`, [EVERY, BATCH]);
  for (const { id } of rows) try { await checkAlerts(id); } catch (error) { console.error("[telemetry] alert check failed", error instanceof Error ? error.name : "error", (error as { code?: string }).code ?? ""); }
  return rows.length > 0;
}

export type AlertView = { id: string; kind: Alert["kind"]; level: string; period: string; percent: number | null; created_at: string };
export async function recentAlerts(projectId: string, finance: boolean): Promise<AlertView[]> {
  const { rows } = await pool.query(`SELECT DISTINCT ON (kind,subject,period) id::text,kind,level,period,percent::float8 AS percent,created_at FROM ai_alert WHERE project_id=$1 AND created_at > now() - interval '60 days' AND cleared_at IS NULL AND ($2::boolean OR NOT (kind=ANY($3::text[]))) ORDER BY kind,subject,period,id DESC`, [projectId, finance, ABOUT_MONEY]);
  return rows.map((r) => ({ ...r, created_at: new Date(r.created_at).toISOString() })).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10);
}
