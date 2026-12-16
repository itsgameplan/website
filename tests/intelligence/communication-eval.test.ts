import { strict as assert } from "node:assert";
import { test } from "node:test";
import { runCommunicationEvaluation, type Ratio } from "../helpers/communication-eval";

/**
 * The labelled messages of `npm run communication:eval`, with the rule-based stand-in for the AI. The floors are regression
 * guards for GamePlan's own rules, a little under what was measured; they say nothing about how well Claude does.
 */
test("the labelled messages: no duplicate task, no wrong project, and the rules keep their level", async () => {
  const { summary: s, results } = await runCommunicationEvaluation();
  const at = (name: string, r: Ratio, floor: number) => assert.ok((r.value ?? 0) >= floor, `${name} ${r.num}/${r.den}: ${results.filter((x) => x.issues.length).map((x) => `${x.id} ${x.issues.join(", ")}`).join(" | ")}`);
  assert.ok(s.scenarios >= 60);
  at("duplicate prevention", s.duplicatePrevention, 1);
  at("project association", s.association, 1);
  at("scope", s.scope, 0.95);
  at("precision", s.precision, 0.9);
  at("recall", s.recall, 0.9);
  at("automatic precision", s.automaticPrecision, 0.85);
  // whatever is wrong, it is never more than an extra task: nothing else may happen without a person
  for (const r of results) for (const issue of r.issues.filter((i) => i.startsWith("WRONG AUTOMATIC ACTION"))) assert.match(issue, /: (CREATE_TASK|LINK_TO_TASK) /, r.id);
});
