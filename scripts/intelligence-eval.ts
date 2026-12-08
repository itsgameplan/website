/**
 * Runs the Project Intelligence evaluation over the synthetic dataset and rewrites
 * docs/project-intelligence/EVALUATION.md.
 *
 *   npm run intelligence:eval
 *
 * Always uses an in-memory PGlite database and a fake Gmail API: it never loads .env.local and never connects to a
 * real database. The AI provider is the deterministic mock unless INTELLIGENCE_EVAL_LIVE=1 AND ANTHROPIC_API_KEY,
 * ANTHROPIC_FAST_MODEL and ANTHROPIC_REASONING_MODEL are set in the shell (live runs cost API usage).
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderMarkdown, runEvaluation } from "../tests/helpers/intelligence-eval";

async function main() {
  const wantsLive = process.env.INTELLIGENCE_EVAL_LIVE === "1";
  const configured = ["ANTHROPIC_API_KEY", "ANTHROPIC_FAST_MODEL", "ANTHROPIC_REASONING_MODEL"].every((k) => (process.env[k] ?? "").trim());
  if (wantsLive && !configured) {
    console.error("INTELLIGENCE_EVAL_LIVE=1 needs ANTHROPIC_API_KEY, ANTHROPIC_FAST_MODEL and ANTHROPIC_REASONING_MODEL. Running with the mock instead.");
  }
  const live = wantsLive && configured;
  if (live) process.env.INTELLIGENCE_AI_PROVIDER = "anthropic";
  const report = await runEvaluation({ live });
  const pct = (r: { value: number | null; num: number; den: number }) => (r.value === null ? "n/a" : `${(r.value * 100).toFixed(1)}% (${r.num}/${r.den})`);
  console.log(`Provider: ${report.provider}${live ? ` (${report.model})` : " (measures pipeline guards, not Claude quality)"}`);
  console.log(`Scenarios: ${report.scenarios} in ${report.categories} categories`);
  console.log(`Matching precision: ${pct(report.matching.precision)}  recall: ${pct(report.matching.recall)}  auto-assign precision: ${pct(report.matching.autoAssignPrecision)}`);
  console.log(`Recommendation accuracy: ${pct(report.recommendations.accuracy)}  expected types produced: ${pct(report.recommendations.expectedRecall)}  forbidden produced: ${report.recommendations.forbiddenProduced}`);
  console.log(`Rejected by verification: ${pct(report.rejectedRate)}  unsupported share: ${pct(report.unsupportedShare)}`);
  console.log(`Duplicates: ${report.duplicates}  evidence attribution: ${pct(report.evidenceAttribution)}  false financial confirmations: ${report.falseFinancialConfirmations}  injected mutations: ${report.injectedMutations}`);
  for (const c of report.perCategory) console.log(`  ${c.category.padEnd(22)} n=${c.n}  precision ${pct(c.precision)}  recall ${pct(c.recall)}  accuracy ${pct(c.accuracy)}`);
  const out = resolve(process.cwd(), "docs/project-intelligence/EVALUATION.md");
  writeFileSync(out, renderMarkdown(report));
  console.log(`Wrote ${out}`);
}

main().catch((error) => { console.error(error); process.exit(1); });
