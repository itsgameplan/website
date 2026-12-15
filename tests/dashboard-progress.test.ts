import { strict as assert } from "node:assert";
import { test } from "node:test";
import { milestoneState, portfolioProgress, progressPercent, taskWeights } from "@/lib/progress";

test("progress is completed weight over total weight, rounded; no tasks is null, never 0%", () => {
  assert.equal(progressPercent(0, 0), null);
  assert.equal(progressPercent(3, 0), null);
  assert.equal(progressPercent(0, 5), 0);
  assert.equal(progressPercent(1, 3), 33);
  assert.equal(progressPercent(2, 3), 67);
  assert.equal(progressPercent(1, 8), 13); // 12.5 rounds up
  assert.equal(progressPercent(5, 5), 100);
  assert.equal(progressPercent(9, 5), 100); // never above 100
  assert.equal(progressPercent(-2, 5), 0);
});

test("weights, not counts: one heavy done task outweighs two light open ones", () => {
  const w = taskWeights([{ status: "DONE", weight: 6 }, { status: "TODO", weight: 1 }, { status: "BLOCKED", weight: 1 }]);
  assert.deepEqual([w.total, w.done, w.progress], [8, 6, 75]);
  assert.equal(taskWeights([]).progress, null);
});

test("portfolio: mean over projects with tasks that are not cancelled, and how many that is", () => {
  const p = portfolioProgress([
    { status: "ACTIVE", total_weight: 4, done_weight: 2 },      // 50
    { status: "COMPLETED", total_weight: 3, done_weight: 3 },   // 100
    { status: "ACTIVE", total_weight: 0, done_weight: 0 },      // no tasks: left out (used to count as 0%)
    { status: "CANCELLED", total_weight: 10, done_weight: 0 },  // cancelled: left out
  ]);
  assert.deepEqual(p, { value: 75, projects: 2 });
  assert.deepEqual(portfolioProgress([]), { value: null, projects: 0 });
  assert.deepEqual(portfolioProgress([{ status: "CANCELLED", total_weight: 1, done_weight: 0 }]), { value: null, projects: 0 });
});

test("milestone state is honest: finished, late, at risk, on track, or no tasks (no claim)", () => {
  const base = { today: "2026-06-10", doneWeight: 0, totalWeight: 4, taskCount: 4, doneCount: 0 };
  assert.equal(milestoneState({ ...base, due: "2026-06-20", progress: 25 }), "on_track");        // 10 days away
  assert.equal(milestoneState({ ...base, due: "2026-06-17", progress: 74 }), "at_risk");         // 7 days away, under 75%
  assert.equal(milestoneState({ ...base, due: "2026-06-17", progress: 75 }), "on_track");
  assert.equal(milestoneState({ ...base, due: "2026-06-10", progress: 50 }), "at_risk");         // due today
  assert.equal(milestoneState({ ...base, due: "2026-06-09", progress: 90 }), "late");
  assert.equal(milestoneState({ ...base, due: "2026-06-09", progress: null, totalWeight: 0, taskCount: 0 }), "late"); // no tasks and past due
  assert.equal(milestoneState({ ...base, due: "2026-06-20", progress: null, totalWeight: 0, taskCount: 0 }), "no_tasks");
  assert.equal(milestoneState({ ...base, due: "2026-06-01", progress: 100, doneWeight: 4, doneCount: 4 }), "done");
});
