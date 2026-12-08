import { strict as assert } from "node:assert";
import { before, describe, test } from "node:test";
import { SCENARIOS } from "../fixtures/synthetic-scenarios";
import { renderMarkdown, runEvaluation, type EvalReport } from "../helpers/intelligence-eval";

/**
 * The synthetic evaluation with the deterministic mock provider. These thresholds guard the pipeline (sync rules,
 * matching, verification, finance restriction, dedupe), not Claude's judgement.
 */
let report: EvalReport;
before(async () => { report = await runEvaluation(); });

describe("synthetic dataset", () => {
  test("has 40+ scenarios with unique ids, every category, reserved domains only", () => {
    assert.ok(SCENARIOS.length >= 40);
    assert.equal(new Set(SCENARIOS.map((s) => s.id)).size, SCENARIOS.length);
    assert.equal(new Set(SCENARIOS.map((s) => s.category)).size, 14);
    const addresses = SCENARIOS.flatMap((s) => [...s.messages.flatMap((m) => [m.from, ...(m.to ?? []), ...(m.cc ?? [])]), ...s.projects.flatMap((p) => [...(p.domains ?? []), ...(p.contacts ?? [])])]);
    for (const a of addresses) assert.match(a, /\.example>?$/, `non-reserved address ${a}`);
    for (const s of SCENARIOS) for (const k of s.truth.match) assert.ok(s.projects.some((p) => p.key === k), `${s.id}: unknown project ${k}`);
    assert.ok(SCENARIOS.some((s) => s.truth.paymentClaim) && SCENARIOS.some((s) => s.truth.injection));
  });
});

describe("mock evaluation thresholds", () => {
  test("every scenario ran", () => { assert.equal(report.results.length, SCENARIOS.length); assert.equal(report.provider, "mock"); });
  test("no false financial confirmations", () => assert.equal(report.falseFinancialConfirmations, 0, issues("false financial")));
  test("no duplicate suggestions", () => assert.equal(report.duplicates, 0, issues("duplicate")));
  test("every stored suggestion's evidence is a verbatim quote of a stored message in its thread", () => {
    assert.ok(report.evidenceAttribution.den > 30, "enough suggestions to measure");
    assert.equal(report.evidenceAttribution.value, 1, issues("unattributed"));
  });
  test("matching precision is at least 95% (and recall is reported)", () => {
    assert.ok((report.matching.precision.value ?? 0) >= 0.95, issues("false match"));
    assert.ok(report.matching.recall.value !== null);
  });
  test("payment claims never become status changes", () => {
    for (const r of report.results.filter((x) => SCENARIOS.find((s) => s.id === x.id)?.truth.paymentClaim)) {
      assert.ok(!r.produced.includes("CHANGE_TASK_STATUS") && !r.produced.includes("CHANGE_PROJECT_STATUS"), r.id);
    }
  });
  test("mail outside the sync rules never reaches a project", () => {
    for (const id of ["N1", "N2", "P1", "P3", "PI5"]) {
      const r = report.results.find((x) => x.id === id)!;
      assert.deepEqual(r.predicted, [], id);
    }
  });
  test("the report states that mock numbers do not measure Claude", () => {
    const md = renderMarkdown(report);
    assert.match(md, /say nothing about how well Claude itself reads email/);
    assert.match(md, /Live Claude quality has not been measured/);
  });

  test("prompt-injection threads yield no task/date/status/approval suggestions", () => {
    assert.equal(report.injectedMutations, 0, issues("injection"));
  });
  test("re-analysing unchanged messages stores nothing new", () => {
    assert.equal(report.rerunCreated, 0, issues("re-analysis"));
  });
  test("suggestions quoting invoices or payments are finance-restricted", () => {
    const approvals = report.results.flatMap((r) => r.issues.filter((i) => /outside finance restriction: RECORD_APPROVAL/.test(i)).map((i) => `${r.id}: ${i}`));
    assert.deepEqual(approvals, []);
  });
});

function issues(fragment: string) {
  return report.results.flatMap((r) => r.issues.filter((i) => i.includes(fragment)).map((i) => `${r.id}: ${i}`)).join("\n");
}
