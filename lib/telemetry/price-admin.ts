import { pool } from "@/lib/db";
import { log, optional, projectId, ProjectError, required, transaction } from "@/lib/project-writes";
import { ENVIRONMENTS } from "@/lib/telemetry/keys";
import { forgetPrices } from "@/lib/telemetry/pricing";
import { BILLED_UNITS, BILLING_TIERS, isModel, isProvider } from "@/packages/ai-telemetry/src/contract";

/**
 * Adding prices, and recording what a provider really charged. A price is never edited or removed: a change is a new
 * row with its own start, and recorded costs keep pointing at the old one. Only admins get here (checked by the routes).
 */

const MILLION = BigInt(1_000_000);
/** "2.50" (per million tokens, or per use) as millionths, exactly. The limits keep the cost of the largest possible event inside a database number. */
function rate(value: unknown, name: string, needed: boolean, digits = 3): string | null {
  if (value === undefined || value === null || value === "") { if (needed) throw new ProjectError(`${name} is required. Enter 0 only if the provider really charges nothing.`); return null; }
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(String(value).trim());
  if (!m || m[1].length > digits) throw new ProjectError(`${name} must be a price below ${10 ** digits} with at most 6 decimals.`);
  return String(BigInt(m[1]) * MILLION + BigInt((m[2] ?? "").padEnd(6, "0")));
}
function moment(value: unknown, name: string): string {
  const text = typeof value === "string" ? value.trim() : "", at = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(text) ? Date.parse(text) : NaN;
  if (Number.isNaN(at)) throw new ProjectError(`${name}: use a valid date.`);
  return new Date(at).toISOString();
}

export type PriceView = { id: string; provider: string; model: string; billing_tier: string; input_over: string; effective_from: string; effective_to: string | null; currency: string; input: string; output: string; cache_read: string | null; cache_write: string | null; cache_write_long: string | null; unit_rates: Record<string, number>; regional_percent: number | null; source: string; verified_on: string; note: string; in_use: boolean };
/** Prices with the newest first per model. `in_use`: applies to calls made now. */
export async function listPrices(): Promise<PriceView[]> {
  const amount = (column: string) => `trim_scale(${column}::numeric / 1000000)::text`;
  const { rows } = await pool.query(`SELECT id::text,provider,model,billing_tier,input_over::text,effective_from,effective_to,currency,${amount("input_rate")} AS input,${amount("output_rate")} AS output,${amount("cache_read_rate")} AS cache_read,${amount("cache_write_rate")} AS cache_write,${amount("cache_write_long_rate")} AS cache_write_long,unit_rates,regional_percent,source,verified_on::text AS verified_on,note,
      (effective_from = max(effective_from) FILTER (WHERE effective_from <= now()) OVER (PARTITION BY provider,model,billing_tier,input_over) AND (effective_to IS NULL OR effective_to > now())) IS TRUE AS in_use
    FROM ai_model_price ORDER BY provider,model,billing_tier='standard' DESC,billing_tier,effective_from DESC,input_over`);
  return rows.map((r) => ({ ...r, effective_from: new Date(r.effective_from).toISOString(), effective_to: r.effective_to ? new Date(r.effective_to).toISOString() : null }));
}

/** Models that were called without a price, the most used first: what an admin has to look up. */
export async function unpricedModels() {
  const { rows } = await pool.query<{ provider: string; model: string; billing_tier: string; calls: number; first: string }>(`SELECT provider,model,COALESCE(billing_tier,'standard') AS billing_tier,count(*)::int AS calls,min(occurred_at) AS first FROM ai_usage_event WHERE cost_basis='UNPRICED' GROUP BY 1,2,3 ORDER BY calls DESC LIMIT 50`);
  return rows.map((r) => ({ ...r, first: new Date(r.first).toISOString() }));
}

/** Adds a price from a date on. With a date in the past it also prices the calls since then that had none, and only those. */
export async function addPrice(input: Record<string, unknown>, actor: string): Promise<string> {
  const provider = required(input.provider, "Provider", 40).toLowerCase(), model = required(input.model, "Model", 120).toLowerCase();
  if (!isProvider(provider)) throw new ProjectError("The provider is a short name such as openai.");
  if (!isModel(model)) throw new ProjectError("Use the model's name as the provider writes it, such as gpt-5.5.");
  const tier = BILLING_TIERS.find((t) => t !== "other" && t === (input.billingTier || "standard"));
  if (!tier) throw new ProjectError("Choose a billing type.");
  const over = String(input.inputOver || "0");
  if (!/^\d{1,9}$/.test(over)) throw new ProjectError("The prompt size must be a whole number of tokens.");
  const currency = String(input.currency || "USD").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new ProjectError("Use a 3-letter currency code, such as USD.");
  const from = moment(input.effectiveFrom, "Valid from"), to = input.effectiveTo ? moment(input.effectiveTo, "Valid until") : null;
  if (to && to <= from) throw new ProjectError("The end must come after the start.");
  const source = required(input.source, "Where the price comes from", 300), verified = moment(input.verifiedOn, "Checked on").slice(0, 10);
  if (verified > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) throw new ProjectError("Checked on can't be in the future.");
  const units: Record<string, number> = {};
  for (const unit of BILLED_UNITS) { const r = rate((input.units as Record<string, unknown> | undefined)?.[unit], "A price per use", false, 2); if (r !== null) units[unit] = Number(r); }
  const percent = input.regionalPercent === undefined || input.regionalPercent === null || input.regionalPercent === "" ? null : Number(input.regionalPercent);
  if (percent !== null && !(Number.isInteger(percent) && percent >= 0 && percent <= 200)) throw new ProjectError("The regional surcharge is a whole percentage from 0 to 200.");
  try {
    const { rows } = await pool.query<{ id: string }>(`INSERT INTO ai_model_price(provider,model,billing_tier,input_over,effective_from,effective_to,currency,input_rate,output_rate,cache_read_rate,cache_write_rate,cache_write_long_rate,unit_rates,regional_percent,source,verified_on,note,created_by,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,clock_timestamp()) RETURNING id::text`, [provider, model, tier, over, from, to, currency, rate(input.input, "The input price", true), rate(input.output, "The output price", true),
      rate(input.cacheRead, "The cache read price", false), rate(input.cacheWrite, "The cache write price", false), rate(input.cacheWriteLong, "The long cache write price", false), JSON.stringify(units), percent, source, verified, optional(input.note, 500) ?? "", actor]);
    forgetPrices();
    return rows[0].id;
  } catch (error) { if ((error as { code?: string }).code === "23505") throw new ProjectError("There is already a price for this model, billing type, prompt size and start date. Use a later start date.", 409); throw error; }
}

/**
 * The provider's invoice for a month, next to what was calculated for it at that moment. Estimates are never changed by
 * it. The caller has checked finance access to the project.
 */
export async function reconcileMonth(project: string, input: Record<string, unknown>, actor: string) {
  const valid = projectId(project), environment = ENVIRONMENTS.find((e) => e === input.environment), provider = String(input.provider ?? "").toLowerCase(), month = String(input.month ?? ""), currency = String(input.currency ?? "").toUpperCase(), minor = String(input.invoicedMinor ?? "");
  if (!environment) throw new ProjectError("Choose production, staging or development.");
  if (!isProvider(provider)) throw new ProjectError("The provider is a short name such as openai.");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ProjectError("Use a month such as 2026-12.");
  if (!/^[A-Z]{3}$/.test(currency)) throw new ProjectError("Use a 3-letter currency code, such as USD.");
  if (!/^\d{1,12}$/.test(minor)) throw new ProjectError("Enter the invoiced amount.");
  return transaction(async (client) => {
    const inMonth = `day >= $4::date AND day < $4::date + interval '1 month'`;
    const { rows: waiting } = await client.query(`SELECT 1 FROM ai_usage_pending p JOIN monitored_deployment d ON d.id=p.deployment_id WHERE d.project_id=$1 AND d.environment=$2 AND p.day >= $3::date AND p.day < $3::date + interval '1 month' LIMIT 1`, [valid, environment, `${month}-01`]);
    if (waiting.length) throw new ProjectError("Usage of this month is still being added up. Try again in a minute.", 409);
    const { rows } = await client.query<{ id: string; calculated_pico: string; incomplete: string }>(`INSERT INTO ai_cost_reconciliation(project_id,environment,provider,month,currency,invoiced_minor,calculated_pico,incomplete_calls,reference,created_by)
      SELECT $1,$2,$3,$4::date,$5,$6,COALESCE((SELECT sum(cost_pico) FROM ai_usage_daily WHERE project_id=$1 AND environment=$2 AND provider=$3 AND currency=$5 AND ${inMonth}),0),COALESCE((SELECT sum(unpriced_calls+partial_calls+missing_usage_calls) FROM ai_usage_daily WHERE project_id=$1 AND environment=$2 AND provider=$3 AND ${inMonth}),0),$7,$8 RETURNING id::text,calculated_pico::text,incomplete_calls::text AS incomplete`,
      [valid, environment, provider, `${month}-01`, currency, minor, optional(input.reference, 200) ?? "", actor]);
    await log(client, valid, actor, "ai.invoice_recorded", { environment, provider, month });
    return { id: rows[0].id, calculatedPico: rows[0].calculated_pico, incompleteCalls: Number(rows[0].incomplete), invoicedMinor: minor, currency };
  });
}
export async function listReconciliations(project: string) {
  return (await pool.query(`SELECT id::text,environment,provider,to_char(month,'YYYY-MM') AS month,currency,invoiced_minor::text,calculated_pico::text,incomplete_calls::int,reference,created_at FROM ai_cost_reconciliation WHERE project_id=$1 ORDER BY month DESC,id DESC LIMIT 200`, [projectId(project)])).rows;
}
