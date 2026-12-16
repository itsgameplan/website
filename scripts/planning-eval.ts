/**
 * Plans the ten test briefs with a real model and prints measured results. Costs money, so it only runs when asked:
 *   .env.eval.local: ANTHROPIC_API_KEY, ANTHROPIC_PLANNING_MODEL, ANTHROPIC_FAST_MODEL, PLANNING_EVAL_BUDGET_USD (at most 10)
 *   npm run planning:eval
 * Uses a throw-away in-process database, never a configured one; the budget is enforced by the same accounting as the app.
 */
import { writeFileSync } from "node:fs";
import { BRIEFS } from "../tests/fixtures/planning-briefs";
import { scorePlan } from "../tests/helpers/plan-eval";
import { installTestDatabase } from "../tests/helpers/pglite-pool";

async function main() {
  const budget = Number(process.env.PLANNING_EVAL_BUDGET_USD);
  if (!process.env.ANTHROPIC_API_KEY || !process.env.ANTHROPIC_PLANNING_MODEL || !(budget > 0 && budget <= 10)) throw new Error("Set ANTHROPIC_API_KEY, ANTHROPIC_PLANNING_MODEL, ANTHROPIC_FAST_MODEL and PLANNING_EVAL_BUDGET_USD (more than 0, at most 10) in .env.eval.local.");
  Object.assign(process.env, { PROJECT_INTELLIGENCE_ENABLED: "true", CLAUDE_INTELLIGENCE_ENABLED: "true", INTELLIGENCE_AI_PROVIDER: "", ANTHROPIC_REASONING_MODEL: process.env.ANTHROPIC_PLANNING_MODEL, ANTHROPIC_DAILY_BUDGET_USD: String(budget), ANTHROPIC_MONTHLY_BUDGET_USD: String(budget) });
  const { pool, db } = await installTestDatabase();
  const { planFromText } = await import("@/lib/planning/ai");
  const { normalizeText } = await import("@/lib/planning/documents");
  const project = String((await pool.query(`INSERT INTO project(slug,title,client_name) VALUES('eval','Evaluation','Nobody') RETURNING id`)).rows[0].id);
  const results: Record<string, unknown>[] = [];
  let first: Awaited<ReturnType<typeof planFromText>> | null = null;
  for (const b of BRIEFS) {
    const started = Date.now();
    try {
      const previous = b.id === "revision" && first ? { milestones: first.milestones, tasks: first.tasks } : null;
      const plan = await planFromText({ projectId: project, projectTitle: b.title, userId: null, importId: b.id, planKey: "eval", previous }, normalizeText(b.text), { onStage: async () => {}, saved: {}, save: async () => {} });
      first ??= plan;
      results.push({ id: b.id, seconds: Math.round((Date.now() - started) / 1000), ...scorePlan(b, plan) });
    } catch (error) { results.push({ id: b.id, seconds: Math.round((Date.now() - started) / 1000), failed: (error as Error).message }); if ((error as Error).name === "BudgetExceededError") break; }
  }
  const usage = (await pool.query(`SELECT model, purpose, count(*)::int AS calls, sum(input_tokens+cache_read_tokens+cache_write_tokens)::int AS input, sum(output_tokens)::int AS output, sum(cost_usd_micros)::float/1000000 AS usd FROM ai_usage_record GROUP BY 1,2`)).rows;
  console.table(results); console.table(usage);
  writeFileSync("planning-eval-results.json", JSON.stringify({ at: new Date().toISOString(), results, usage }, null, 2));
  await db.close();
}
main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
