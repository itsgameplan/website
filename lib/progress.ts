/**
 * Progress, in one place. Every screen that shows "x% done" goes through these functions.
 *
 *   progress = completed task weight / total task weight * 100, rounded to a whole percent.
 *
 * No tasks (or a total weight of 0) means "no progress yet to report": `null`, never 0%, so a project that
 * simply has no tasks cannot drag an average down or read as "stalled".
 */

export function progressPercent(doneWeight: number, totalWeight: number): number | null {
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) return null;
  const done = Math.min(Math.max(0, doneWeight), totalWeight);
  // integer arithmetic: round half up without floating point surprises
  return Math.floor((200 * done + totalWeight) / (2 * totalWeight));
}

/** Weights of a list of tasks (a task counts once, with its weight; weights below 0 count as 0). */
export function taskWeights(tasks: { status: string; weight: number }[]) {
  let total = 0, done = 0;
  for (const t of tasks) {
    const w = Math.max(0, Number(t.weight) || 0);
    total += w;
    if (t.status === "DONE") done += w;
  }
  return { total, done, progress: progressPercent(done, total) };
}

/** The portfolio figure: the mean of the projects' own progress, over projects that have tasks and are not cancelled. */
export function portfolioProgress(projects: { status: string; total_weight: number; done_weight: number }[]) {
  let sum = 0, counted = 0;
  for (const p of projects) {
    if (p.status === "CANCELLED") continue;
    const own = progressPercent(p.done_weight, p.total_weight);
    if (own === null) continue;
    sum += own;
    counted++;
  }
  return { value: counted ? Math.floor((2 * sum + counted) / (2 * counted)) : null, projects: counted };
}

export type MilestoneState = "done" | "late" | "at_risk" | "on_track" | "no_tasks";

/**
 * How a milestone is doing, for the dashboard. Deliberately plain:
 *  - done:     it has tasks and all of them are finished
 *  - no_tasks: nothing to measure, so nothing is claimed ("on track" would be a guess)
 *  - late:     the due date has passed and work is left
 *  - at_risk:  due within 7 days and less than 75% done
 *  - on_track: everything else
 * `today` and `due` are "YYYY-MM-DD" days in the workspace time zone.
 */
export function milestoneState(m: { due: string; today: string; progress: number | null; doneWeight: number; totalWeight: number; taskCount: number; doneCount: number }): MilestoneState {
  if (m.taskCount > 0 && m.doneCount === m.taskCount) return "done";
  if (m.due < m.today) return "late";
  if (m.progress === null) return "no_tasks";
  const days = Math.round((Date.parse(`${m.due}T00:00:00Z`) - Date.parse(`${m.today}T00:00:00Z`)) / 86_400_000);
  return days <= 7 && m.progress < 75 ? "at_risk" : "on_track";
}
