/**
 * Runs the communication evaluation and prints the numbers and every deviation.
 *   npm run communication:eval
 * In-memory database, invented messages, rule-based stand-in for the AI. With INTELLIGENCE_EVAL_LIVE=1 and ANTHROPIC_API_KEY,
 * ANTHROPIC_FAST_MODEL and ANTHROPIC_REASONING_MODEL in the shell (or .env.eval.local) it asks Claude, which costs money.
 */
import { runCommunicationEvaluation, type Ratio } from "../tests/helpers/communication-eval";

async function main() {
  const live = process.env.INTELLIGENCE_EVAL_LIVE === "1" && ["ANTHROPIC_API_KEY", "ANTHROPIC_FAST_MODEL", "ANTHROPIC_REASONING_MODEL"].every((k) => process.env[k]?.trim());
  if (process.env.INTELLIGENCE_EVAL_LIVE === "1" && !live) console.error("A live run needs ANTHROPIC_API_KEY, ANTHROPIC_FAST_MODEL and ANTHROPIC_REASONING_MODEL. Using the mock.");
  if (live) process.env.INTELLIGENCE_AI_PROVIDER = "anthropic";
  const { results, summary: s } = await runCommunicationEvaluation({ live });
  const pct = (r: Ratio) => (r.value === null ? "n/a" : `${(r.value * 100).toFixed(1)}% (${r.num}/${r.den})`);
  console.log(`Provider: ${live ? `Claude (${process.env.ANTHROPIC_FAST_MODEL} / ${process.env.ANTHROPIC_REASONING_MODEL})` : "rule-based mock: measures GamePlan's rules, not Claude"}\nScenarios: ${s.scenarios}, answered without AI: ${s.withoutAi}`);
  for (const [name, v] of Object.entries({ "Action extraction precision": s.precision, "Action extraction recall": s.recall, "Automatic task precision": s.automaticPrecision, "Automatic task recall": s.automaticRecall, "Duplicate prevention": s.duplicatePrevention, "Scope classification": s.scope, "Project association": s.association, "Wrong automatic actions": s.wrongAutomatic })) console.log(`${name.padEnd(30)} ${pct(v)}`);
  console.log(`Average pipeline time ${s.averageMs.toFixed(0)} ms, of which AI ${s.averageAiMs.toFixed(0)} ms; tokens in ${s.averageInput.toFixed(0)}, out ${s.averageOutput.toFixed(0)}; cost $${s.averageCostUsd.toFixed(5)} per analysed message`);
  for (const r of results.filter((x) => x.issues.length)) console.log(`  ${r.id} [${r.category}] ${r.issues.join("; ")}`);
}
main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
