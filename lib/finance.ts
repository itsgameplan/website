import { pool } from "@/lib/db";
import type { PoolClient } from "pg";
import type { AppUser } from "@/lib/permissions";

export class FinanceError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

type FeeType = "DEVELOPMENT" | "MONTHLY_RECURRING" | "BONUS" | "CANCELLATION" | "ADDITIONAL";
type FeeState = "PLANNED" | "ACTIVE" | "TRIGGERED" | "WAIVED" | "CANCELLED";
const feeTypes: FeeType[] = ["DEVELOPMENT", "MONTHLY_RECURRING", "BONUS", "CANCELLATION", "ADDITIONAL"];
const feeStates: FeeState[] = ["PLANNED", "ACTIVE", "TRIGGERED", "WAIVED", "CANCELLED"];
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

function requiredString(value: unknown, name: string, max = 160) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new FinanceError(`${name} is required (maximum ${max} characters).`);
  return value.trim();
}
function optionalDate(value: unknown, name: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !isoDate.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) throw new FinanceError(`${name} must be a valid YYYY-MM-DD date.`);
  return value;
}
function minor(value: unknown, positive = false): string {
  if ((typeof value !== "string" && typeof value !== "number") || !/^(0|[1-9]\d{0,14})$/.test(String(value)) || (positive && String(value) === "0")) throw new FinanceError("Amount must be a positive integer in minor units.");
  return String(value);
}
function integerId(value: unknown, name = "ID") {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new FinanceError(`${name} is invalid.`);
  return id;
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
async function projectCurrency(client: PoolClient, projectId: number) {
  const project = await client.query("SELECT id FROM project WHERE id = $1 AND archived = false FOR UPDATE", [projectId]);
  if (!project.rowCount) throw new FinanceError("Project not found.", 404);
  const result = await client.query<{ currency: string }>(`SELECT currency FROM project_contract WHERE project_id=$1 UNION ALL SELECT currency FROM project_fee WHERE project_id=$1 UNION ALL SELECT currency FROM project_charge WHERE project_id=$1 LIMIT 1`, [projectId]);
  return result.rows[0]?.currency ?? "EGP";
}
async function activity(client: PoolClient, projectId: number, actorId: string, action: string, metadata: Record<string, unknown>) {
  await client.query("INSERT INTO project_activity(project_id, actor_id, action, metadata) VALUES($1,$2,$3,$4)", [projectId, actorId, action, JSON.stringify(metadata)]);
}

/** Rebuild the materialized per-project report from authoritative contract/fee/charge/payment rows. */
export async function rebuildFinancialSummary(client: PoolClient, projectId: number) {
  await client.query(`
    WITH chosen AS (
      SELECT COALESCE((SELECT currency FROM project_contract WHERE project_id=$1),
        (SELECT currency FROM project_fee WHERE project_id=$1 LIMIT 1),
        (SELECT currency FROM project_charge WHERE project_id=$1 LIMIT 1), 'EGP') AS currency
    ), fees AS (
      SELECT
        COALESCE(SUM(amount_minor) FILTER (WHERE type='DEVELOPMENT' AND state IN ('ACTIVE','TRIGGERED')),0)::BIGINT development,
        COALESCE(SUM(amount_minor) FILTER (WHERE type='BONUS' AND state='TRIGGERED'),0)::BIGINT bonus,
        COALESCE(SUM(amount_minor) FILTER (WHERE type='ADDITIONAL' AND state IN ('ACTIVE','TRIGGERED')),0)::BIGINT additional,
        COALESCE(SUM(amount_minor) FILTER (WHERE type='CANCELLATION' AND state='TRIGGERED'),0)::BIGINT cancellation,
        COALESCE(SUM(amount_minor) FILTER (WHERE type='MONTHLY_RECURRING' AND state='ACTIVE' AND (effective_at IS NULL OR effective_at<=CURRENT_DATE)),0)::BIGINT mrr
      FROM project_fee WHERE project_id=$1
    ), charge_balances AS (
      SELECT c.id, c.amount_minor, c.due_at, c.status,
        COALESCE((SELECT SUM(p.amount_minor) FROM project_payment p WHERE p.charge_id=c.id),0)::BIGINT paid
      FROM project_charge c WHERE c.project_id=$1 AND c.status NOT IN ('DRAFT','VOID')
    ), charges AS (
      SELECT COALESCE(SUM(amount_minor) FILTER (WHERE due_at<=CURRENT_DATE),0)::BIGINT due,
        COALESCE(SUM(paid),0)::BIGINT collected,
        COALESCE(SUM(GREATEST(amount_minor-paid,0)) FILTER (WHERE due_at<=CURRENT_DATE),0)::BIGINT outstanding
      FROM charge_balances
    )
    INSERT INTO project_financial_summary(project_id,currency,contract_minor,development_minor,bonus_minor,additional_minor,cancellation_minor,mrr_minor,due_minor,collected_minor,outstanding_minor,calculated_at)
    SELECT $1, chosen.currency, COALESCE((SELECT value_minor FROM project_contract WHERE project_id=$1),0),
      fees.development, fees.bonus, fees.additional, fees.cancellation, fees.mrr,
      charges.due, charges.collected, charges.outstanding, now()
    FROM chosen CROSS JOIN fees CROSS JOIN charges
    ON CONFLICT(project_id) DO UPDATE SET currency=EXCLUDED.currency,contract_minor=EXCLUDED.contract_minor,
      development_minor=EXCLUDED.development_minor,bonus_minor=EXCLUDED.bonus_minor,
      additional_minor=EXCLUDED.additional_minor,cancellation_minor=EXCLUDED.cancellation_minor,mrr_minor=EXCLUDED.mrr_minor,
      due_minor=EXCLUDED.due_minor,collected_minor=EXCLUDED.collected_minor,outstanding_minor=EXCLUDED.outstanding_minor,calculated_at=now()
  `, [projectId]);
}

/** Day-based MRR and due amounts change at midnight even without a write. */
async function refreshStaleFinancialSummaries(projectId?: number) {
  await transaction(async (client) => {
    const { rows } = await client.query<{ project_id: string }>(
      `SELECT project_id FROM project_financial_summary
       WHERE calculated_at::date < CURRENT_DATE AND ($1::bigint IS NULL OR project_id=$1)
       FOR UPDATE`, [projectId ?? null],
    );
    for (const row of rows) await rebuildFinancialSummary(client, Number(row.project_id));
  });
}

export async function getProjectFinance(projectId: number) {
  await refreshStaleFinancialSummaries(projectId);
  const [contract, fees, charges, payments, summary] = await Promise.all([
    pool.query("SELECT * FROM project_contract WHERE project_id=$1", [projectId]),
    pool.query("SELECT * FROM project_fee WHERE project_id=$1 ORDER BY created_at DESC,id DESC", [projectId]),
    pool.query("SELECT c.*,COALESCE(SUM(p.amount_minor),0)::BIGINT paid_minor FROM project_charge c LEFT JOIN project_payment p ON p.charge_id=c.id WHERE c.project_id=$1 GROUP BY c.id ORDER BY c.due_at DESC,c.id DESC", [projectId]),
    pool.query("SELECT p.* FROM project_payment p JOIN project_charge c ON c.id=p.charge_id WHERE c.project_id=$1 ORDER BY p.paid_at DESC,p.id DESC", [projectId]),
    pool.query("SELECT * FROM project_financial_summary WHERE project_id=$1", [projectId]),
  ]);
  const totals = summary.rows[0] as Record<string, string> | undefined;
  const contractDiscrepancyMinor = totals ? (BigInt(totals.contract_minor) - BigInt(totals.development_minor) - BigInt(totals.bonus_minor) - BigInt(totals.additional_minor) - BigInt(totals.cancellation_minor)).toString() : null;
  return { contract: contract.rows[0] ?? null, fees: fees.rows, charges: charges.rows, payments: payments.rows, summary: summary.rows[0] ?? null, contractDiscrepancyMinor };
}

export async function setContract(projectId: number, actorId: string, input: Record<string, unknown>) {
  const value = minor(input.valueMinor);
  const currency = currencyCode(input.currency ?? "EGP");
  const signedAt = optionalDate(input.signedAt, "Signed date");
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 2000) : null;
  return transaction(async (client) => {
    const existing = await projectCurrency(client, projectId);
    const hasTerms = await client.query("SELECT 1 FROM project_fee WHERE project_id=$1 UNION ALL SELECT 1 FROM project_charge WHERE project_id=$1 LIMIT 1", [projectId]);
    if (hasTerms.rowCount && currency !== existing) throw new FinanceError("Currency cannot change after fees or charges exist.", 409);
    await client.query(`INSERT INTO project_contract(project_id,value_minor,currency,signed_at,notes,updated_by) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(project_id) DO UPDATE SET value_minor=EXCLUDED.value_minor,currency=EXCLUDED.currency,signed_at=EXCLUDED.signed_at,notes=EXCLUDED.notes,updated_by=EXCLUDED.updated_by,updated_at=now()`, [projectId,value,currency,signedAt,notes,actorId]);
    await rebuildFinancialSummary(client, projectId);
    await activity(client,projectId,actorId,"contract.updated",{valueMinor:value,currency});
    return { ok: true };
  });
}

export async function addFee(projectId: number, actorId: string, input: Record<string, unknown>) {
  const type = input.type;
  const state = input.state ?? "PLANNED";
  if (!feeTypes.includes(type as FeeType) || !feeStates.includes(state as FeeState)) throw new FinanceError("Fee type or state is invalid.");
  if ((type === "BONUS" || type === "CANCELLATION") && state === "ACTIVE") throw new FinanceError("Conditional fees must be triggered explicitly.");
  const label = requiredString(input.label, "Fee label");
  const amount = minor(input.amountMinor, true);
  const effectiveAt = optionalDate(input.effectiveAt, "Effective date");
  const dueAt = optionalDate(input.dueAt, "Due date");
  if (type === "MONTHLY_RECURRING" && !effectiveAt) throw new FinanceError("Recurring fees require an effective date.");
  return transaction(async (client) => {
    const currency = await projectCurrency(client,projectId);
    const result = await client.query<{id:string}>(`INSERT INTO project_fee(project_id,type,label,amount_minor,currency,state,effective_at,due_at,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [projectId,type,label,amount,currency,state,effectiveAt,dueAt,actorId]);
    const id = Number(result.rows[0].id);
    if (type !== "MONTHLY_RECURRING" && (state === "ACTIVE" || state === "TRIGGERED")) {
      await client.query(`INSERT INTO project_charge(project_id,fee_id,label,amount_minor,currency,due_at,created_by)
        VALUES($1,$2,$3,$4,$5,COALESCE($6::date,CURRENT_DATE),$7)`,[projectId,id,label,amount,currency,dueAt,actorId]);
    }
    await rebuildFinancialSummary(client, projectId);
    await activity(client,projectId,actorId,"fee.created",{feeId:id,type,state});
    return { id };
  });
}

/** Change fee terms; billed one-time charges follow the fee, but settled cash never changes. */
export async function updateFee(projectId: number, feeId: number, actorId: string, input: Record<string, unknown>) {
  const label = requiredString(input.label, "Fee label");
  const amount = minor(input.amountMinor, true);
  const effectiveAt = optionalDate(input.effectiveAt, "Effective date");
  const dueAt = optionalDate(input.dueAt, "Due date");
  return transaction(async (client) => {
    await projectCurrency(client, projectId);
    const { rows } = await client.query<{ type: FeeType; amount_minor: string; effective_at: string | null }>(
      `SELECT type,amount_minor,effective_at::text AS effective_at FROM project_fee WHERE id=$1 AND project_id=$2 FOR UPDATE`, [feeId, projectId]);
    const fee = rows[0];
    if (!fee) throw new FinanceError("Fee not found.", 404);
    if (fee.type === "MONTHLY_RECURRING" && !effectiveAt) throw new FinanceError("Recurring fees require an effective date.");
    const charges = await client.query<{ id: string; status: string }>(`SELECT id,status FROM project_charge WHERE fee_id=$1 FOR UPDATE`, [feeId]);
    if (fee.type === "MONTHLY_RECURRING" && charges.rowCount && effectiveAt !== fee.effective_at) throw new FinanceError("Recurring start date cannot change after charges exist.", 409);
    if (fee.type !== "MONTHLY_RECURRING" && charges.rows[0]) {
      if (charges.rows[0].status === "VOID") throw new FinanceError("Voided fee charges cannot be edited.", 409);
      const { rows: paid } = await client.query<{ total: string }>(`SELECT COALESCE(SUM(amount_minor),0)::text total FROM project_payment WHERE charge_id=$1`, [charges.rows[0].id]);
      if (BigInt(amount) < BigInt(paid[0].total)) throw new FinanceError("Fee amount cannot be less than payments already collected.", 409);
    }
    await client.query(`UPDATE project_fee SET label=$3,amount_minor=$4,effective_at=$5,due_at=$6,updated_at=now() WHERE id=$1 AND project_id=$2`, [feeId,projectId,label,amount,effectiveAt,dueAt]);
    if (fee.type !== "MONTHLY_RECURRING" && charges.rows[0]) {
      await client.query(`UPDATE project_charge SET label=$2,amount_minor=$3,due_at=COALESCE($4::date,due_at),
        status=CASE WHEN (SELECT COALESCE(SUM(amount_minor),0) FROM project_payment WHERE charge_id=$1)=0 THEN 'DUE'
          WHEN (SELECT COALESCE(SUM(amount_minor),0) FROM project_payment WHERE charge_id=$1)=$3::bigint THEN 'PAID'
          ELSE 'PARTIALLY_PAID' END,updated_at=now() WHERE id=$1`, [charges.rows[0].id,label,amount,dueAt]);
    }
    await rebuildFinancialSummary(client, projectId);
    await activity(client, projectId, actorId, "fee.updated", { feeId, oldAmountMinor: fee.amount_minor, amountMinor: amount });
    return { ok: true };
  });
}

export async function setFeeState(projectId: number, feeId: number, actorId: string, state: FeeState) {
  if (!feeStates.includes(state)) throw new FinanceError("Fee state is invalid.");
  return transaction(async (client) => {
    await projectCurrency(client,projectId);
    const fee = await client.query<{id:string;type:FeeType;label:string;amount_minor:string;currency:string;due_at:string|null;state:FeeState}>("SELECT * FROM project_fee WHERE id=$1 AND project_id=$2 FOR UPDATE",[feeId,projectId]);
    if (!fee.rowCount) throw new FinanceError("Fee not found.",404);
    const row = fee.rows[0];
    const charges = await client.query("SELECT id FROM project_charge WHERE fee_id=$1 LIMIT 1",[feeId]);
    if (charges.rowCount && row.type !== "MONTHLY_RECURRING" && state !== row.state) throw new FinanceError("Void the charge before changing a billed fee.",409);
    if ((row.type === "BONUS" || row.type === "CANCELLATION") && state === "ACTIVE") throw new FinanceError("Conditional fees must be triggered explicitly.");
    await client.query("UPDATE project_fee SET state=$1,updated_at=now() WHERE id=$2",[state,feeId]);
    if (row.type !== "MONTHLY_RECURRING" && !charges.rowCount && (state === "ACTIVE" || state === "TRIGGERED")) {
      await client.query(`INSERT INTO project_charge(project_id,fee_id,label,amount_minor,currency,due_at,created_by)
        VALUES($1,$2,$3,$4,$5,COALESCE($6::date,CURRENT_DATE),$7)`,[projectId,feeId,row.label,row.amount_minor,row.currency,row.due_at,actorId]);
    }
    await rebuildFinancialSummary(client,projectId);
    await activity(client,projectId,actorId,"fee.state_changed",{feeId,from:row.state,to:state});
    return { ok:true };
  });
}

export async function addManualCharge(projectId:number,actorId:string,input:Record<string,unknown>) {
  const label=requiredString(input.label,"Charge label");
  const amount=minor(input.amountMinor,true);
  const dueAt=optionalDate(input.dueAt,"Due date");
  if (!dueAt) throw new FinanceError("Due date is required.");
  return transaction(async client=>{
    const currency=await projectCurrency(client,projectId);
    const result=await client.query<{id:string}>(`INSERT INTO project_charge(project_id,label,amount_minor,currency,due_at,created_by)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[projectId,label,amount,currency,dueAt,actorId]);
    const id=Number(result.rows[0].id);
    await rebuildFinancialSummary(client,projectId);
    await activity(client,projectId,actorId,"charge.created",{chargeId:id});
    return {id};
  });
}

export async function updateManualCharge(projectId: number, chargeId: number, actorId: string, input: Record<string, unknown>) {
  const label = requiredString(input.label, "Charge label");
  const amount = minor(input.amountMinor, true);
  const dueAt = optionalDate(input.dueAt, "Due date");
  if (!dueAt) throw new FinanceError("Due date is required.");
  return transaction(async (client) => {
    await projectCurrency(client, projectId);
    const { rows } = await client.query<{ fee_id: string | null; status: string; amount_minor: string }>(`SELECT fee_id,status,amount_minor FROM project_charge WHERE id=$1 AND project_id=$2 FOR UPDATE`, [chargeId,projectId]);
    const charge = rows[0];
    if (!charge) throw new FinanceError("Charge not found.", 404);
    if (charge.fee_id) throw new FinanceError("Edit the linked fee instead.", 409);
    if (charge.status === "VOID") throw new FinanceError("Voided charges cannot be edited.", 409);
    const { rows: paid } = await client.query<{ total: string }>(`SELECT COALESCE(SUM(amount_minor),0)::text total FROM project_payment WHERE charge_id=$1`, [chargeId]);
    const settled = BigInt(paid[0].total);
    if (BigInt(amount) < settled) throw new FinanceError("Charge amount cannot be less than payments already collected.", 409);
    await client.query(`UPDATE project_charge SET label=$3,amount_minor=$4,due_at=$5,
      status=CASE WHEN $6::bigint=0 THEN 'DUE' WHEN $6::bigint=$4::bigint THEN 'PAID' ELSE 'PARTIALLY_PAID' END,
      updated_at=now() WHERE id=$1 AND project_id=$2`, [chargeId,projectId,label,amount,dueAt,settled.toString()]);
    await rebuildFinancialSummary(client, projectId);
    await activity(client, projectId, actorId, "charge.updated", { chargeId, oldAmountMinor: charge.amount_minor, amountMinor: amount });
    return { ok: true };
  });
}

export async function voidCharge(projectId:number,chargeId:number,actorId:string) {
  return transaction(async client=>{
    await projectCurrency(client,projectId);
    const charge=await client.query("SELECT id FROM project_charge WHERE id=$1 AND project_id=$2 AND status!='VOID' FOR UPDATE",[chargeId,projectId]);
    if (!charge.rowCount) throw new FinanceError("Charge not found.",404);
    const paid=await client.query<{total:string}>("SELECT COALESCE(SUM(amount_minor),0)::BIGINT total FROM project_payment WHERE charge_id=$1",[chargeId]);
    if (BigInt(paid.rows[0].total)!==BigInt(0)) throw new FinanceError("Reverse payments before voiding a charge.",409);
    await client.query("UPDATE project_charge SET status='VOID',updated_at=now() WHERE id=$1",[chargeId]);
    await rebuildFinancialSummary(client,projectId);
    await activity(client,projectId,actorId,"charge.voided",{chargeId});
    return {ok:true};
  });
}

export async function recordPayment(projectId:number,actorId:string,input:Record<string,unknown>) {
  const chargeId=integerId(input.chargeId,"Charge ID");
  const reversalOf=input.reversalOf ? integerId(input.reversalOf,"Payment ID") : null;
  const amount=reversalOf ? null : minor(input.amountMinor,true);
  const method=typeof input.method==="string" ? input.method.trim().slice(0,80) : null;
  const reference=typeof input.reference==="string" ? input.reference.trim().slice(0,160) : null;
  return transaction(async client=>{
    await projectCurrency(client,projectId);
    const charge=await client.query<{amount_minor:string;status:string}>("SELECT amount_minor,status FROM project_charge WHERE id=$1 AND project_id=$2 FOR UPDATE",[chargeId,projectId]);
    if (!charge.rowCount || charge.rows[0].status==="VOID" || charge.rows[0].status==="DRAFT") throw new FinanceError("Charge not found or not payable.",404);
    let signedAmount:string;
    if (reversalOf) {
      const original=await client.query<{amount_minor:string}>("SELECT amount_minor FROM project_payment WHERE id=$1 AND charge_id=$2 AND reversal_of IS NULL FOR UPDATE",[reversalOf,chargeId]);
      if (!original.rowCount) throw new FinanceError("Payment not found.",404);
      const prior=await client.query("SELECT 1 FROM project_payment WHERE reversal_of=$1",[reversalOf]);
      if (prior.rowCount) throw new FinanceError("Payment was already reversed.",409);
      signedAmount=(-BigInt(original.rows[0].amount_minor)).toString();
    } else signedAmount=amount!;
    const paid=await client.query<{total:string}>("SELECT COALESCE(SUM(amount_minor),0)::BIGINT total FROM project_payment WHERE charge_id=$1",[chargeId]);
    const next=BigInt(paid.rows[0].total)+BigInt(signedAmount);
    if (next<BigInt(0) || next>BigInt(charge.rows[0].amount_minor)) throw new FinanceError("Payment exceeds charge balance.",409);
    const result=await client.query<{id:string}>(`INSERT INTO project_payment(charge_id,amount_minor,method,reference,reversal_of,recorded_by)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[chargeId,signedAmount,method,reference,reversalOf,actorId]);
    await client.query("UPDATE project_charge SET status=$1,updated_at=now() WHERE id=$2",[next===BigInt(0)?"DUE":next===BigInt(charge.rows[0].amount_minor)?"PAID":"PARTIALLY_PAID",chargeId]);
    await rebuildFinancialSummary(client,projectId);
    await activity(client,projectId,actorId,reversalOf?"payment.reversed":"payment.recorded",{paymentId:Number(result.rows[0].id),chargeId,amountMinor:signedAmount});
    return {id:Number(result.rows[0].id)};
  });
}

/** Generate only elapsed monthly cycles; a unique (fee, month) key makes retries safe. */
export async function generateRecurringCharges(projectId:number,actorId:string,through?:unknown) {
  const end=optionalDate(through,"Through date") ?? new Date().toISOString().slice(0,10);
  if (end>new Date().toISOString().slice(0,10)) throw new FinanceError("Cannot generate future charges.");
  return transaction(async client=>{
    await projectCurrency(client,projectId);
    const result=await client.query(`WITH cycles AS (
      SELECT f.id fee_id,f.project_id,f.label,f.amount_minor,f.currency,f.effective_at
      FROM project_fee f WHERE f.project_id=$1 AND f.type='MONTHLY_RECURRING' AND f.state='ACTIVE' AND f.effective_at<=$2::date
    ), due_cycles AS (
      SELECT c.*,g.month_start::date billing_period,
        (g.month_start::date + (least(extract(day from c.effective_at)::int,extract(day from (g.month_start + interval '1 month - 1 day'))::int)-1) * interval '1 day')::date due_at
      FROM cycles c CROSS JOIN LATERAL generate_series(date_trunc('month',c.effective_at),date_trunc('month',$2::date),interval '1 month') g(month_start)
    )
    INSERT INTO project_charge(project_id,fee_id,label,amount_minor,currency,billing_period,due_at,created_by)
    SELECT project_id,fee_id,label,amount_minor,currency,billing_period,due_at,$3 FROM due_cycles WHERE due_at<=$2::date
    ON CONFLICT DO NOTHING RETURNING id`,[projectId,end,actorId]);
    await rebuildFinancialSummary(client,projectId);
    if (result.rowCount) await activity(client,projectId,actorId,"charges.generated",{count:result.rowCount,through:end});
    return {created:result.rowCount};
  });
}

export async function financeReport(user:AppUser,input:{search?:string;status?:string;currency?:string;from?:string;to?:string;limit?:number;offset?:number}={}) {
  await refreshStaleFinancialSummaries();
  const from=optionalDate(input.from,"Start date");
  const to=optionalDate(input.to,"End date");
  if (from && to && from>to) throw new FinanceError("Start date must precede end date.");
  const currency=input.currency ? currencyCode(input.currency) : null;
  if (input.status && !["PLANNED","ACTIVE","ON_HOLD","COMPLETED","CANCELLED"].includes(input.status)) throw new FinanceError("Project status is invalid.");
  const status=input.status || null;
  const search=(input.search??"").trim().slice(0,120);
  const limit=Number.isSafeInteger(input.limit) && input.limit !== undefined && input.limit >= 1 ? Math.min(input.limit,100) : 50;
  const offset=Number.isSafeInteger(input.offset) && input.offset !== undefined && input.offset >= 0 ? input.offset : 0;
  const where=`p.archived=false AND ($1::text='' OR p.title ILIKE '%'||$1||'%' OR p.client_name ILIKE '%'||$1||'%') AND ($2::text IS NULL OR p.status=$2) AND ($3::text IS NULL OR s.currency=$3) AND ($4::boolean OR EXISTS(SELECT 1 FROM project_member m WHERE m.project_id=p.id AND m.user_id=$5))`;
  const params=[search,status,currency,user.role==="OWNER"||user.role==="ADMIN",user.id];
  const rows=await pool.query(`SELECT p.id,p.title,p.client_name,p.status,s.* FROM project p JOIN project_financial_summary s ON s.project_id=p.id WHERE ${where} ORDER BY p.title ASC,p.id ASC LIMIT $6 OFFSET $7`,[...params,limit,offset]);
  const totals=await pool.query(`SELECT s.currency,count(*)::int projects,COALESCE(SUM(s.contract_minor),0)::text contract_minor,COALESCE(SUM(s.development_minor),0)::text development_minor,COALESCE(SUM(s.bonus_minor),0)::text bonus_minor,COALESCE(SUM(s.additional_minor),0)::text additional_minor,COALESCE(SUM(s.cancellation_minor),0)::text cancellation_minor,COALESCE(SUM(s.mrr_minor),0)::text mrr_minor,COALESCE(SUM(s.due_minor),0)::text due_minor,COALESCE(SUM(s.collected_minor),0)::text collected_minor,COALESCE(SUM(s.outstanding_minor),0)::text outstanding_minor
    FROM project p JOIN project_financial_summary s ON s.project_id=p.id WHERE ${where} GROUP BY s.currency ORDER BY s.currency`,params);
  const trend=await pool.query(`SELECT c.currency,to_char(date_trunc('month',pay.paid_at),'YYYY-MM') AS billing_month,SUM(pay.amount_minor)::text collected_minor
    FROM project_payment pay JOIN project_charge c ON c.id=pay.charge_id JOIN project p ON p.id=c.project_id JOIN project_financial_summary s ON s.project_id=p.id
    WHERE ${where} AND ($6::date IS NULL OR pay.paid_at >= $6::date) AND ($7::date IS NULL OR pay.paid_at < ($7::date + 1))
    GROUP BY c.currency,date_trunc('month',pay.paid_at) ORDER BY billing_month DESC LIMIT 24`,[...params,from,to]);
  const collectedInRange=await pool.query(`SELECT c.currency,COALESCE(SUM(pay.amount_minor),0)::text collected_minor
    FROM project_payment pay JOIN project_charge c ON c.id=pay.charge_id JOIN project p ON p.id=c.project_id JOIN project_financial_summary s ON s.project_id=p.id
    WHERE ${where} AND ($6::date IS NULL OR pay.paid_at >= $6::date) AND ($7::date IS NULL OR pay.paid_at < ($7::date + 1))
    GROUP BY c.currency ORDER BY c.currency`,[...params,from,to]);
  const overdue=await pool.query(`SELECT s.currency,COALESCE(SUM(GREATEST(c.amount_minor-COALESCE(paid.total,0),0)),0)::text overdue_minor
    FROM project p JOIN project_financial_summary s ON s.project_id=p.id
    JOIN project_charge c ON c.project_id=p.id AND c.due_at<CURRENT_DATE AND c.status NOT IN ('VOID','DRAFT')
    LEFT JOIN LATERAL (SELECT SUM(amount_minor) total FROM project_payment WHERE charge_id=c.id) paid ON true
    WHERE ${where} GROUP BY s.currency ORDER BY s.currency`,params);
  const count=await pool.query<{count:string}>(`SELECT count(*)::text count FROM project p JOIN project_financial_summary s ON s.project_id=p.id WHERE ${where}`,params);
  return {rows:rows.rows,totalsByCurrency:totals.rows,collectedInRangeByCurrency:collectedInRange.rows,overdueByCurrency:overdue.rows,monthlyTrend:trend.rows,total:Number(count.rows[0].count)};
}

