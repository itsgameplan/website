import { pool } from "@/lib/db";
import type { PoolClient } from "pg";

/**
 * Project finance, simple model:
 *  - a contract: a value, paid UPFRONT (all due on the start date) or in INSTALMENTS (N equal monthly parts from
 *    the start date), plus the amount collected so far (set directly, e.g. with a slider);
 *  - a subscription: expected monthly income from a start date.
 * Remaining, due-to-date and overdue are derived; nothing is stored twice except the per-project summary
 * (project_financial_summary), which the Finance page and dashboard read and which is rebuilt on every write
 * and once a day (due amounts move with the date).
 * Every change to the collected amount is logged in project_collection_event for the monthly trend.
 */

export class FinanceError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export type Plan = "UPFRONT" | "INSTALMENTS";
export type ContractRow = {
  value_minor: string | number | bigint; currency: string; plan: Plan; instalments: number;
  signed_at: string | Date | null; collected_minor: string | number | bigint | null;
  monthly_minor: string | number | bigint; subscription_start: string | Date | null; notes?: string | null;
};
export type ScheduleItem = { index: number; due_on: string; amount_minor: string; paid_minor: string; state: "paid" | "partial" | "overdue" | "due" | "upcoming" };

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const big = (v: unknown) => BigInt(String(v ?? 0));
const ZERO = BigInt(0);
const maxBig = (a: bigint, b: bigint) => (a > b ? a : b);
const minBig = (a: bigint, b: bigint) => (a < b ? a : b);

/** A DATE column (Date at UTC midnight, or "YYYY-MM-DD") as "YYYY-MM-DD". */
export const dayOf = (v: string | Date | null | undefined) => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** start + n calendar months, clamped to the end of shorter months (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(start: string, n: number) {
  const [y, m, d] = start.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** The instalment schedule: the value split into equal parts (the last one takes the rounding remainder). */
export function schedule(c: ContractRow, today: string): ScheduleItem[] {
  const value = big(c.value_minor);
  if (value <= ZERO) return [];
  const n = c.plan === "INSTALMENTS" ? Math.max(1, Math.min(120, Number(c.instalments) || 1)) : 1;
  const start = dayOf(c.signed_at) ?? today;
  const part = value / BigInt(n);
  let left = maxBig(ZERO, big(c.collected_minor));
  return Array.from({ length: n }, (_, i) => {
    const amount = i === n - 1 ? value - part * BigInt(n - 1) : part;
    const paid = minBig(amount, left);
    left -= paid;
    const due_on = addMonths(start, i);
    const state: ScheduleItem["state"] = paid >= amount ? "paid" : paid > ZERO ? "partial" : due_on < today ? "overdue" : due_on === today ? "due" : "upcoming";
    return { index: i + 1, due_on, amount_minor: amount.toString(), paid_minor: paid.toString(), state };
  });
}

/** Everything the summary shows, from one contract row and today's date ("YYYY-MM-DD"). */
export function contractTotals(c: ContractRow | null, today: string) {
  if (!c) return { contract: ZERO, collected: ZERO, remaining: ZERO, due: ZERO, overdue: ZERO, mrr: ZERO };
  const contract = big(c.value_minor);
  const collected = minBig(maxBig(ZERO, big(c.collected_minor)), contract);
  const due = schedule(c, today).filter((s) => s.due_on <= today).reduce((a, s) => a + BigInt(s.amount_minor), ZERO);
  const subscriptionStart = dayOf(c.subscription_start);
  const mrr = !subscriptionStart || subscriptionStart <= today ? big(c.monthly_minor) : ZERO;
  return { contract, collected, remaining: contract - collected, due, overdue: maxBig(ZERO, due - collected), mrr };
}

function optionalDate(value: unknown, name: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !isoDate.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) throw new FinanceError(`${name} must be a valid YYYY-MM-DD date.`);
  return value;
}
function minor(value: unknown, name: string): bigint {
  if ((typeof value !== "string" && typeof value !== "number") || !/^(0|[1-9]\d{0,14})$/.test(String(value))) throw new FinanceError(`${name} must be a whole, non-negative amount in minor units.`);
  return BigInt(String(value));
}
function currencyCode(value: unknown) {
  if (typeof value !== "string" || !/^[A-Z]{3}$/.test(value)) throw new FinanceError("Currency must be a three-letter ISO code.");
  return value;
}
async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
async function activity(client: PoolClient, projectId: number, actorId: string, action: string, metadata: Record<string, unknown>) {
  await client.query("INSERT INTO project_activity(project_id, actor_id, action, metadata) VALUES($1,$2,$3,$4)", [projectId, actorId, action, JSON.stringify(metadata)]);
}
async function today(client: Pick<PoolClient, "query">) {
  const { rows } = await client.query<{ d: string | Date }>("SELECT CURRENT_DATE AS d");
  return dayOf(rows[0].d)!;
}
async function lockProject(client: PoolClient, projectId: number) {
  const project = await client.query("SELECT id FROM project WHERE id = $1 AND archived = false FOR UPDATE", [projectId]);
  if (!project.rowCount) throw new FinanceError("Project not found.", 404);
}
const CONTRACT_COLUMNS = "value_minor, currency, plan, instalments, signed_at, collected_minor, monthly_minor, subscription_start, notes, updated_at";

/** Rewrites the per-project summary from the contract row. */
export async function rebuildFinancialSummary(client: Pick<PoolClient, "query">, projectId: number) {
  const { rows } = await client.query<ContractRow>(`SELECT ${CONTRACT_COLUMNS} FROM project_contract WHERE project_id=$1`, [projectId]);
  const c = rows[0] ?? null;
  const t = contractTotals(c, await today(client));
  await client.query(`
    INSERT INTO project_financial_summary(project_id,currency,contract_minor,development_minor,bonus_minor,additional_minor,cancellation_minor,mrr_minor,due_minor,collected_minor,outstanding_minor,overdue_minor,calculated_at)
    VALUES($1,$2,$3,0,0,0,0,$4,$5,$6,$7,$8,now())
    ON CONFLICT(project_id) DO UPDATE SET currency=EXCLUDED.currency, contract_minor=EXCLUDED.contract_minor,
      development_minor=0, bonus_minor=0, additional_minor=0, cancellation_minor=0, mrr_minor=EXCLUDED.mrr_minor,
      due_minor=EXCLUDED.due_minor, collected_minor=EXCLUDED.collected_minor, outstanding_minor=EXCLUDED.outstanding_minor,
      overdue_minor=EXCLUDED.overdue_minor, calculated_at=now()`,
    [projectId, c?.currency ?? "EGP", t.contract.toString(), t.mrr.toString(), t.due.toString(), t.collected.toString(), t.remaining.toString(), t.overdue.toString()]);
}

export async function getProjectFinance(projectId: number) {
  const [contract, events, now] = await Promise.all([
    pool.query<ContractRow & { updated_at: Date }>(`SELECT ${CONTRACT_COLUMNS} FROM project_contract WHERE project_id=$1`, [projectId]),
    pool.query(`SELECT e.id, e.delta_minor, e.currency, e.created_at, u.name AS recorded_by_name FROM project_collection_event e LEFT JOIN "user" u ON u.id=e.recorded_by WHERE e.project_id=$1 ORDER BY e.created_at DESC, e.id DESC LIMIT 20`, [projectId]),
    today(pool),
  ]);
  const c = contract.rows[0] ?? null;
  const t = contractTotals(c, now);
  return {
    today: now,
    contract: c && {
      value_minor: String(c.value_minor), currency: c.currency, plan: c.plan, instalments: Number(c.instalments), start_date: dayOf(c.signed_at),
      collected_minor: t.collected.toString(), monthly_minor: String(c.monthly_minor), subscription_start: dayOf(c.subscription_start), notes: c.notes ?? null,
      updated_at: c.updated_at instanceof Date ? c.updated_at.toISOString() : String(c.updated_at),
    },
    totals: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.toString()])) as Record<keyof typeof t, string>,
    schedule: c ? schedule(c, now) : [],
    events: events.rows.map((e) => ({ id: String(e.id), delta_minor: String(e.delta_minor), currency: e.currency, created_at: new Date(e.created_at).toISOString(), recorded_by_name: e.recorded_by_name ?? null })),
  };
}

/**
 * Creates or edits the contract and/or subscription. Every field is optional; only the ones sent change.
 * The collected amount can never exceed the contract value (lowering the value lowers it with it).
 */
export async function saveFinance(projectId: number, actorId: string, input: Record<string, unknown>) {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k) && input[k] !== undefined;
  return transaction(async (client) => {
    await lockProject(client, projectId);
    const { rows } = await client.query<ContractRow>(`SELECT ${CONTRACT_COLUMNS} FROM project_contract WHERE project_id=$1 FOR UPDATE`, [projectId]);
    const old = rows[0];
    const next = {
      value: has("valueMinor") ? minor(input.valueMinor, "Contract value") : big(old?.value_minor),
      currency: has("currency") ? currencyCode(input.currency) : old?.currency ?? "EGP",
      plan: (has("plan") ? input.plan : old?.plan ?? "UPFRONT") as Plan,
      instalments: has("instalments") ? Number(input.instalments) : Number(old?.instalments ?? 1),
      start: has("startDate") ? optionalDate(input.startDate, "Start date") : dayOf(old?.signed_at),
      collected: has("collectedMinor") ? minor(input.collectedMinor, "Collected amount") : big(old?.collected_minor),
      monthly: has("monthlyMinor") ? minor(input.monthlyMinor, "Monthly amount") : big(old?.monthly_minor),
      subStart: has("subscriptionStart") ? optionalDate(input.subscriptionStart, "Subscription start") : dayOf(old?.subscription_start),
      notes: has("notes") ? (typeof input.notes === "string" ? input.notes.trim().slice(0, 2000) || null : null) : old?.notes ?? null,
    };
    if (next.plan !== "UPFRONT" && next.plan !== "INSTALMENTS") throw new FinanceError("Payment plan must be UPFRONT or INSTALMENTS.");
    if (!Number.isInteger(next.instalments) || next.instalments < 1 || next.instalments > 120) throw new FinanceError("Instalments must be a whole number from 1 to 120.");
    if (next.plan === "UPFRONT") next.instalments = 1;
    if (has("collectedMinor") && next.collected > next.value) throw new FinanceError("Collected cannot be more than the contract value.");
    if (next.collected > next.value) next.collected = next.value;
    const before = old ? minBig(big(old.collected_minor), big(old.value_minor)) : ZERO;

    await client.query(`INSERT INTO project_contract(project_id,value_minor,currency,plan,instalments,signed_at,collected_minor,monthly_minor,subscription_start,notes,updated_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT(project_id) DO UPDATE SET value_minor=EXCLUDED.value_minor, currency=EXCLUDED.currency, plan=EXCLUDED.plan, instalments=EXCLUDED.instalments,
        signed_at=EXCLUDED.signed_at, collected_minor=EXCLUDED.collected_minor, monthly_minor=EXCLUDED.monthly_minor, subscription_start=EXCLUDED.subscription_start,
        notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, updated_at=now()`,
      [projectId, next.value.toString(), next.currency, next.plan, next.instalments, next.start, next.collected.toString(), next.monthly.toString(), next.subStart, next.notes, actorId]);
    const delta = next.collected - before;
    if (delta !== ZERO) await client.query(`INSERT INTO project_collection_event(project_id,currency,delta_minor,recorded_by) VALUES($1,$2,$3,$4)`, [projectId, next.currency, delta.toString(), actorId]);
    await rebuildFinancialSummary(client, projectId);
    await activity(client, projectId, actorId, "finance.updated", { valueMinor: next.value.toString(), currency: next.currency, plan: next.plan, instalments: next.instalments, collectedMinor: next.collected.toString(), monthlyMinor: next.monthly.toString() });
    return { ok: true };
  });
}

/** Deletes the contract (value, plan and collected) or the subscription; the other part stays. */
export async function deleteFinancePart(projectId: number, actorId: string, part: unknown) {
  if (part !== "contract" && part !== "subscription") throw new FinanceError("Choose the contract or the subscription to delete.");
  return transaction(async (client) => {
    await lockProject(client, projectId);
    const { rows } = await client.query<ContractRow>(`SELECT ${CONTRACT_COLUMNS} FROM project_contract WHERE project_id=$1 FOR UPDATE`, [projectId]);
    const old = rows[0];
    if (!old) throw new FinanceError("Nothing to delete.", 404);
    if (part === "contract") {
      const collected = minBig(big(old.collected_minor), big(old.value_minor));
      await client.query(`UPDATE project_contract SET value_minor=0, plan='UPFRONT', instalments=1, signed_at=NULL, collected_minor=0, notes=NULL, updated_by=$2, updated_at=now() WHERE project_id=$1`, [projectId, actorId]);
      if (collected > ZERO) await client.query(`INSERT INTO project_collection_event(project_id,currency,delta_minor,recorded_by) VALUES($1,$2,$3,$4)`, [projectId, old.currency, (-collected).toString(), actorId]);
    } else {
      await client.query(`UPDATE project_contract SET monthly_minor=0, subscription_start=NULL, updated_by=$2, updated_at=now() WHERE project_id=$1`, [projectId, actorId]);
    }
    await rebuildFinancialSummary(client, projectId);
    await activity(client, projectId, actorId, `finance.${part}_deleted`, {});
    return { ok: true };
  });
}
