import { pool } from "@/lib/db";
import type { PoolClient } from "pg";
import { adminToday, ADMIN_TIME_ZONE } from "@/lib/format";
import { contractState } from "@/lib/project-lifecycle";

/**
 * Project finance, simple model:
 *  - a contract: a value, paid UPFRONT (all due on the start date) or in INSTALMENTS (N equal monthly parts from
 *    the start date), plus the amount collected so far (set directly, e.g. with a slider);
 *  - a subscription: expected monthly income from a start date.
 * Remaining, due-to-date and overdue are derived; nothing is stored twice except the per-project summary
 * (project_financial_summary), which the Finance page and dashboard read and which is rebuilt on every write
 * and once a day (due amounts move with the date).
 * Every change to the collected amount is logged in project_collection_event (the ledger, and the monthly trend).
 *
 * Rules worth knowing (each one has a test in tests/finance.test.ts):
 *  - One clock. "Today" is the calendar day in the workspace time zone (lib/format.ts, adminToday), for the
 *    schedule, the summaries and their staleness. The database's CURRENT_DATE is never used.
 *  - A contract with no start date has no due dates: nothing is due or overdue until a date is set. (It used to
 *    use "today", so its due date slid forward every day and it could never become overdue.) The project page
 *    always sends a start date, so only old rows and API clients without one are undated.
 *  - Overdue means an instalment whose due date is BEFORE today and is not fully paid. On its due day an
 *    instalment is "due", not "overdue"; due-to-date includes it, overdue does not.
 *  - Ledger: for every project, the sum of its collection events in the contract's currency equals the stored
 *    collected amount, and in every other currency is zero. Lowering collected posts a negative event (a reversal).
 *  - Lowering the contract value below what was collected is refused unless the same save also lowers the
 *    collected amount: money that was received does not quietly disappear.
 *  - Changing the currency while money is collected posts a reversal in the old currency and a new entry in the
 *    new one, in one transaction, so the ledger keeps matching. (Refusing would block fixing a wrong currency.)
 *  - Cancelled projects have no monthly income (their subscription ended with them). Completed projects keep it:
 *    a hosting or maintenance subscription normally starts after the build is done.
 *  - Saves lock the project row, so two saves never interleave; they apply one after the other. A client can send
 *    expectedUpdatedAt (the contract's updated_at it was looking at) to get a 409 instead of overwriting a newer save.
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
export type ScheduleItem = { index: number; due_on: string | null; amount_minor: string; paid_minor: string; state: "paid" | "partial" | "overdue" | "due" | "upcoming" | "undated" };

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
  const start = dayOf(c.signed_at); // no start date: undated, nothing can be late
  const part = value / BigInt(n);
  let left = maxBig(ZERO, big(c.collected_minor));
  return Array.from({ length: n }, (_, i) => {
    const amount = i === n - 1 ? value - part * BigInt(n - 1) : part;
    const paid = minBig(amount, left);
    left -= paid;
    const due_on = start ? addMonths(start, i) : null;
    const state: ScheduleItem["state"] = paid >= amount ? "paid" : paid > ZERO ? "partial" : !due_on ? "undated" : due_on < today ? "overdue" : due_on === today ? "due" : "upcoming";
    return { index: i + 1, due_on, amount_minor: amount.toString(), paid_minor: paid.toString(), state };
  });
}

/** Whether a project's subscription still earns: a cancelled project has none. */
export const earnsMonthly = (projectStatus: string | null | undefined) => projectStatus !== "CANCELLED";

/** Everything the summary shows, from one contract row and today's date ("YYYY-MM-DD"). */
export function contractTotals(c: ContractRow | null, today: string, projectStatus?: string | null) {
  if (!c) return { contract: ZERO, collected: ZERO, remaining: ZERO, due: ZERO, overdue: ZERO, mrr: ZERO };
  const contract = big(c.value_minor);
  const collected = minBig(maxBig(ZERO, big(c.collected_minor)), contract);
  const items = schedule(c, today).filter((s) => s.due_on !== null);
  const due = items.filter((s) => s.due_on! <= today).reduce((a, s) => a + BigInt(s.amount_minor), ZERO);
  const pastDue = items.filter((s) => s.due_on! < today).reduce((a, s) => a + BigInt(s.amount_minor), ZERO);
  const subscriptionStart = dayOf(c.subscription_start);
  const mrr = earnsMonthly(projectStatus) && (!subscriptionStart || subscriptionStart <= today) ? big(c.monthly_minor) : ZERO;
  return { contract, collected, remaining: contract - collected, due, overdue: maxBig(ZERO, pastDue - collected), mrr };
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
async function lockProject(client: PoolClient, projectId: number) {
  const project = await client.query("SELECT id FROM project WHERE id = $1 AND archived = false FOR UPDATE", [projectId]);
  if (!project.rowCount) throw new FinanceError("Project not found.", 404);
}
const CONTRACT_COLUMNS = "value_minor, currency, plan, instalments, signed_at, collected_minor, monthly_minor, subscription_start, notes, updated_at, document_id, signature_date";
type StoredContract = ContractRow & { updated_at: Date; document_id: string | null; signature_date: string | Date | null };

/**
 * Rewrites the summaries of the given projects from their contracts: two statements however many projects
 * (read the contracts, upsert all summaries), instead of three per project.
 */
export async function rebuildFinancialSummaries(client: Pick<PoolClient, "query">, projectIds: number[], now: Date = new Date()) {
  if (!projectIds.length) return;
  const today = adminToday(now);
  const { rows } = await client.query<ContractRow & { project_id: string; status: string; has_contract: boolean }>(
    `SELECT p.id AS project_id, p.status, (c.project_id IS NOT NULL) AS has_contract, c.value_minor, c.currency, c.plan, c.instalments, c.signed_at,
            c.collected_minor, c.monthly_minor, c.subscription_start
       FROM project p LEFT JOIN project_contract c ON c.project_id = p.id
      WHERE p.id = ANY($1::bigint[]) ORDER BY p.id`, [projectIds.map(String)]);
  const col = { id: [] as string[], currency: [] as string[], contract: [] as string[], mrr: [] as string[], due: [] as string[], collected: [] as string[], outstanding: [] as string[], overdue: [] as string[] };
  for (const r of rows) {
    const t = contractTotals(r.has_contract ? r : null, today);
    col.id.push(String(r.project_id)); col.currency.push(r.has_contract ? r.currency : "EGP");
    col.contract.push(t.contract.toString()); col.mrr.push(t.mrr.toString()); col.due.push(t.due.toString());
    col.collected.push(t.collected.toString()); col.outstanding.push(t.remaining.toString()); col.overdue.push(t.overdue.toString());
  }
  if (!col.id.length) return;
  await client.query(`
    INSERT INTO project_financial_summary(project_id,currency,contract_minor,development_minor,bonus_minor,additional_minor,cancellation_minor,mrr_minor,due_minor,collected_minor,outstanding_minor,overdue_minor,calculated_at)
    SELECT t.id, t.currency, t.contract, 0, 0, 0, 0, t.mrr, t.due, t.collected, t.outstanding, t.overdue, $9::timestamptz
      FROM unnest($1::bigint[], $2::text[], $3::bigint[], $4::bigint[], $5::bigint[], $6::bigint[], $7::bigint[], $8::bigint[]) AS t(id, currency, contract, mrr, due, collected, outstanding, overdue)
    ON CONFLICT(project_id) DO UPDATE SET currency=EXCLUDED.currency, contract_minor=EXCLUDED.contract_minor,
      development_minor=0, bonus_minor=0, additional_minor=0, cancellation_minor=0, mrr_minor=EXCLUDED.mrr_minor,
      due_minor=EXCLUDED.due_minor, collected_minor=EXCLUDED.collected_minor, outstanding_minor=EXCLUDED.outstanding_minor,
      overdue_minor=EXCLUDED.overdue_minor, calculated_at=EXCLUDED.calculated_at`,
    [col.id, col.currency, col.contract, col.mrr, col.due, col.collected, col.outstanding, col.overdue, now.toISOString()]);
}

/** Rewrites one project's summary from its contract row. */
export const rebuildFinancialSummary = (client: Pick<PoolClient, "query">, projectId: number, now: Date = new Date()) => rebuildFinancialSummaries(client, [projectId], now);

/**
 * Due and overdue amounts move at midnight (workspace time zone): rebuild every summary that was last calculated
 * on an earlier day. Cheap when nothing is stale (one indexed-free probe, no transaction). When some are, one
 * transaction takes their rows in project-id order with SKIP LOCKED (so two requests never wait on or deadlock
 * each other; a request that finds them locked lets the other one rebuild) and rebuilds them in bulk.
 * Returns how many summaries this call rebuilt.
 */
export async function refreshStaleSummaries(now: Date = new Date(), zone: string = ADMIN_TIME_ZONE) {
  const today = adminToday(now);
  const stale = `(calculated_at AT TIME ZONE $2)::date < $1::date`;
  const probe = await pool.query(`SELECT 1 FROM project_financial_summary WHERE ${stale} LIMIT 1`, [today, zone]);
  if (!probe.rowCount) return 0;
  return transaction(async (client) => {
    const { rows } = await client.query<{ project_id: string }>(`SELECT project_id FROM project_financial_summary WHERE ${stale} ORDER BY project_id FOR UPDATE SKIP LOCKED`, [today, zone]);
    await rebuildFinancialSummaries(client, rows.map((r) => Number(r.project_id)), now);
    return rows.length;
  });
}

export async function getProjectFinance(projectId: number, now: Date = new Date()) {
  const today = adminToday(now);
  const [contract, events, project, document] = await Promise.all([
    pool.query<StoredContract>(`SELECT ${CONTRACT_COLUMNS} FROM project_contract WHERE project_id=$1`, [projectId]),
    pool.query(`SELECT e.id, e.delta_minor, e.currency, e.created_at, u.name AS recorded_by_name FROM project_collection_event e LEFT JOIN "user" u ON u.id=e.recorded_by WHERE e.project_id=$1 ORDER BY e.created_at DESC, e.id DESC LIMIT 20`, [projectId]),
    pool.query<{ status: string }>(`SELECT status FROM project WHERE id=$1`, [projectId]),
    pool.query<{ id: string; original_name: string }>(`SELECT d.id, d.original_name FROM project_contract c JOIN project_document d ON d.id=c.document_id AND d.deleted_at IS NULL WHERE c.project_id=$1`, [projectId]),
  ]);
  const c = contract.rows[0] ?? null;
  const t = contractTotals(c, today, project.rows[0]?.status);
  return {
    today,
    contract: c && {
      value_minor: String(c.value_minor), currency: c.currency, plan: c.plan, instalments: Number(c.instalments), start_date: dayOf(c.signed_at),
      collected_minor: t.collected.toString(), monthly_minor: String(c.monthly_minor), subscription_start: dayOf(c.subscription_start), notes: c.notes ?? null, signature_date: dayOf(c.signature_date), document: document.rows[0] ? { id: String(document.rows[0].id), name: document.rows[0].original_name } : null,
      updated_at: c.updated_at instanceof Date ? c.updated_at.toISOString() : String(c.updated_at),
    },
    contract_state: contractState(c),
    totals: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.toString()])) as Record<keyof typeof t, string>,
    schedule: c ? schedule(c, today) : [],
    events: events.rows.map((e) => ({ id: String(e.id), delta_minor: String(e.delta_minor), currency: e.currency, created_at: new Date(e.created_at).toISOString(), recorded_by_name: e.recorded_by_name ?? null })),
  };
}

/** Who may change a project's money: owners, admins and finance. A project manager with the finance grant reads only. */
export const canEditFinance = (role: string) => role === "OWNER" || role === "ADMIN" || role === "FINANCE";

/**
 * Creates or edits the contract and/or subscription. Every field is optional; only the ones sent change.
 * The collected amount can never exceed the contract value; see the rules at the top of this file.
 */
export async function saveFinance(projectId: number, actorId: string, input: Record<string, unknown>, now: Date = new Date()) {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k) && input[k] !== undefined;
  return transaction(async (client) => {
    await lockProject(client, projectId);
    const { rows } = await client.query<StoredContract>(`SELECT ${CONTRACT_COLUMNS} FROM project_contract WHERE project_id=$1 FOR UPDATE`, [projectId]);
    const old = rows[0];
    if (has("expectedUpdatedAt")) assertUnchanged(input.expectedUpdatedAt, old);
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
      signed: has("signatureDate") ? optionalDate(input.signatureDate, "Signing date") : dayOf(old?.signature_date),
      document: has("documentId") ? (input.documentId ? String(input.documentId) : null) : old?.document_id == null ? null : String(old.document_id),
    };
    const oldDocument = old?.document_id == null ? null : String(old.document_id);
    if (next.document !== oldDocument && next.document) {
      // the stored file itself, not a copy; from now on only people with finance access to the project see it
      const found = /^[1-9]\d{0,17}$/.test(next.document) && (await client.query(`UPDATE project_document SET finance_only=true WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL`, [next.document, projectId])).rowCount;
      if (!found) throw new FinanceError("Contract document not found on this project.", 404);
    }
    if (next.plan !== "UPFRONT" && next.plan !== "INSTALMENTS") throw new FinanceError("Payment plan must be UPFRONT or INSTALMENTS.");
    if (!Number.isInteger(next.instalments) || next.instalments < 1 || next.instalments > 120) throw new FinanceError("Instalments must be a whole number from 1 to 120.");
    if (next.plan === "UPFRONT") next.instalments = 1;

    const oldCollected = old ? maxBig(ZERO, big(old.collected_minor)) : ZERO; // as stored: the ledger follows the stored figure
    if (has("collectedMinor") && next.collected > next.value) throw new FinanceError("Collected cannot be more than the contract value.");
    if (!has("collectedMinor") && next.value < big(old?.value_minor) && next.collected > next.value) {
      throw new FinanceError("The new contract value is below the amount already collected. Lower the collected amount in the same save (that records a refund) or keep the value.");
    }

    await client.query(`INSERT INTO project_contract(project_id,value_minor,currency,plan,instalments,signed_at,collected_minor,monthly_minor,subscription_start,notes,updated_by,document_id,signature_date)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      ON CONFLICT(project_id) DO UPDATE SET value_minor=EXCLUDED.value_minor, currency=EXCLUDED.currency, plan=EXCLUDED.plan, instalments=EXCLUDED.instalments,
        signed_at=EXCLUDED.signed_at, collected_minor=EXCLUDED.collected_minor, monthly_minor=EXCLUDED.monthly_minor, subscription_start=EXCLUDED.subscription_start,
        notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, document_id=EXCLUDED.document_id, signature_date=EXCLUDED.signature_date, updated_at=now()`,
      [projectId, next.value.toString(), next.currency, next.plan, next.instalments, next.start, next.collected.toString(), next.monthly.toString(), next.subStart, next.notes, actorId, next.document, next.signed]);

    const event = (currency: string, delta: bigint) => client.query(`INSERT INTO project_collection_event(project_id,currency,delta_minor,recorded_by) VALUES($1,$2,$3,$4)`, [projectId, currency, delta.toString(), actorId]);
    if (old && old.currency !== next.currency && oldCollected > ZERO) {
      // the money collected so far was in the old currency: reverse it there and book what is collected now in the new one
      await event(old.currency, -oldCollected);
      if (next.collected > ZERO) await event(next.currency, next.collected);
    } else if (next.collected !== oldCollected) {
      await event(next.currency, next.collected - oldCollected);
    }
    await rebuildFinancialSummary(client, projectId, now);
    await activity(client, projectId, actorId, "finance.updated", { valueMinor: next.value.toString(), currency: next.currency, plan: next.plan, instalments: next.instalments, collectedMinor: next.collected.toString(), monthlyMinor: next.monthly.toString() });
    if (next.document !== oldDocument) await activity(client, projectId, actorId, next.document ? "contract.document_attached" : "contract.document_detached", { documentId: next.document ?? oldDocument });
    return { ok: true };
  });
}

/** `seen` is the contract's updated_at the person was looking at, or null when there was none yet. */
function assertUnchanged(seen: unknown, current: { updated_at: Date } | undefined) {
  const at = seen === null ? null : Date.parse(String(seen));
  if (Number.isNaN(at)) throw new FinanceError("expectedUpdatedAt must be a timestamp, or null when there was no contract.");
  if (at !== (current ? new Date(current.updated_at).getTime() : null)) throw new FinanceError("This contract was changed by someone else. Reload and try again.", 409);
}

/** Deletes the contract (value, plan and collected) or the subscription; the other part stays. */
export async function deleteFinancePart(projectId: number, actorId: string, part: unknown, now: Date = new Date(), seen?: unknown) {
  if (part !== "contract" && part !== "subscription") throw new FinanceError("Choose the contract or the subscription to delete.");
  return transaction(async (client) => {
    await lockProject(client, projectId);
    const { rows } = await client.query<ContractRow & { updated_at: Date }>(`SELECT ${CONTRACT_COLUMNS} FROM project_contract WHERE project_id=$1 FOR UPDATE`, [projectId]);
    const old = rows[0];
    if (seen !== undefined) assertUnchanged(seen, old);
    if (!old) throw new FinanceError("Nothing to delete.", 404);
    if (part === "contract") {
      const collected = maxBig(ZERO, big(old.collected_minor));
      await client.query(`UPDATE project_contract SET value_minor=0, plan='UPFRONT', instalments=1, signed_at=NULL, collected_minor=0, notes=NULL, document_id=NULL, signature_date=NULL, updated_by=$2, updated_at=now() WHERE project_id=$1`, [projectId, actorId]);
      if (collected > ZERO) await client.query(`INSERT INTO project_collection_event(project_id,currency,delta_minor,recorded_by) VALUES($1,$2,$3,$4)`, [projectId, old.currency, (-collected).toString(), actorId]);
    } else {
      await client.query(`UPDATE project_contract SET monthly_minor=0, subscription_start=NULL, updated_by=$2, updated_at=now() WHERE project_id=$1`, [projectId, actorId]);
    }
    await rebuildFinancialSummary(client, projectId, now);
    await activity(client, projectId, actorId, `finance.${part}_deleted`, {});
    return { ok: true };
  });
}
