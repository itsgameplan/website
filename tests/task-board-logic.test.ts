import { strict as assert } from "node:assert";
import { test } from "node:test";
import { applyPending, dueDay, dueText, filterTasks, finishMove, isOverdue, localToday, NO_FILTER, parseWeight, progressOf, reconcile, startMove, type PendingMap, type TaskLike } from "@/components/admin/task-board-logic";

const task = (id: number, extra: Partial<TaskLike> = {}): TaskLike => ({ id, title: `T${id}`, status: "TODO", priority: "NORMAL", assignee_id: null, milestone_id: null, due_at: null, weight: 1, ...extra });

test("a move shows at once and a failed save rolls it back", () => {
  let pending: PendingMap = {};
  const started = startMove(pending, 1, "DONE");
  pending = started.pending;
  assert.equal(applyPending([task(1)], pending)[0].status, "DONE");
  const failed = finishMove(pending, 1, started.seq, false);
  assert.equal(failed.rolledBack, true);
  assert.equal(applyPending([task(1)], failed.pending)[0].status, "TODO");
});

test("moving the same task twice quickly: the newest move wins, even when the older save fails", () => {
  let pending: PendingMap = {};
  const first = startMove(pending, 1, "IN_PROGRESS"); pending = first.pending;
  const second = startMove(pending, 1, "DONE"); pending = second.pending;
  assert.equal(pending[1].inflight, 2);
  assert.equal(applyPending([task(1)], pending)[0].status, "DONE");
  const older = finishMove(pending, 1, first.seq, false); // the older save fails: ignored, the newer move is on its way
  assert.equal(older.rolledBack, false);
  assert.equal(applyPending([task(1)], older.pending)[0].status, "DONE");
  const newer = finishMove(older.pending, 1, second.seq, true);
  assert.equal(newer.pending[1].settled, true);
  assert.equal(applyPending([task(1)], newer.pending)[0].status, "DONE", "stays until the refreshed data arrives");
  assert.deepEqual(reconcile(newer.pending), {});
});

test("a failed newest move rolls back even if an older one succeeded; unsettled entries survive a refresh", () => {
  let pending: PendingMap = {};
  const first = startMove(pending, 2, "IN_PROGRESS"); pending = first.pending;
  const second = startMove(pending, 2, "BLOCKED"); pending = second.pending;
  pending = finishMove(pending, 2, first.seq, true).pending;
  assert.equal(Object.keys(reconcile(pending)).length, 1, "a save is still running");
  const result = finishMove(pending, 2, second.seq, false);
  assert.equal(result.rolledBack, true);
  assert.deepEqual(result.pending, {});
});

test("different tasks have independent pending state", () => {
  let pending: PendingMap = {};
  pending = startMove(pending, 1, "DONE").pending;
  pending = startMove(pending, 2, "BLOCKED").pending;
  const shown = applyPending([task(1), task(2), task(3)], pending).map((t) => t.status);
  assert.deepEqual(shown, ["DONE", "BLOCKED", "TODO"]);
});

test("progress is weight-based", () => {
  const p = progressOf([{ status: "DONE", weight: 1 }, { status: "TODO", weight: 3 }]);
  assert.deepEqual(p, { count: 2, doneCount: 1, totalWeight: 4, doneWeight: 1, percent: 25 });
  assert.equal(progressOf([]).percent, 0);
  assert.equal(progressOf([{ status: "DONE", weight: 0 }]).percent, 100);
});

test("a date-only due date reads the same in every time zone and overdue compares days", () => {
  for (const zone of ["Pacific/Honolulu", "UTC", "Pacific/Kiritimati"]) {
    const out = process.env.TZ; process.env.TZ = zone;
    assert.equal(dueText("2027-06-15T00:00:00.000Z"), "15 Jun");
    assert.equal(localToday(new Date(2027, 5, 15, 23, 30)), "2027-06-15");
    process.env.TZ = out;
  }
  assert.equal(dueDay("2027-06-15T00:00:00.000Z"), "2027-06-15");
  assert.equal(dueText(null), "No due date");
  assert.equal(isOverdue({ due_at: "2027-06-14T00:00:00.000Z", status: "TODO" }, "2027-06-15"), true);
  assert.equal(isOverdue({ due_at: "2027-06-15T00:00:00.000Z", status: "TODO" }, "2027-06-15"), false, "due today is not overdue");
  assert.equal(isOverdue({ due_at: "2027-06-01T00:00:00.000Z", status: "DONE" }, "2027-06-15"), false);
  assert.equal(isOverdue({ due_at: null, status: "TODO" }, "2027-06-15"), false);
});

test("filters combine; weight text is validated", () => {
  const tasks = [task(1, { assignee_id: "a", priority: "HIGH", milestone_id: 5 }), task(2, { priority: "HIGH" }), task(3, { assignee_id: "a" })];
  assert.equal(filterTasks(tasks, NO_FILTER).length, 3);
  assert.deepEqual(filterTasks(tasks, { ...NO_FILTER, priority: "HIGH", assignee: "a" }).map((t) => t.id), [1]);
  assert.deepEqual(filterTasks(tasks, { ...NO_FILTER, assignee: "none" }).map((t) => t.id), [2]);
  assert.deepEqual(filterTasks(tasks, { ...NO_FILTER, milestone: "none" }).map((t) => t.id), [2, 3]);
  assert.deepEqual(parseWeight(" 40 "), { value: 40 });
  for (const bad of ["", "0", "1001", "1.5", "-2", "abc"]) assert.ok("error" in parseWeight(bad), bad);
});

test("a form sends only what was changed since it opened", async () => {
  const { changedFields } = await import("@/components/admin/task-board-logic");
  const opened = { title: "Ap", status: "PLANNED", dueDate: "2026-01-01" };
  assert.deepEqual(changedFields(opened, { ...opened, title: "App" }), { title: "App" });
  assert.deepEqual(changedFields(opened, { ...opened, dueDate: "" }), { dueDate: "" });
  assert.deepEqual(changedFields(opened, { ...opened }), {});
});
