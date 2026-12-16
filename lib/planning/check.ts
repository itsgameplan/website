import { MILESTONE_TEXT, milestoneText, TASK_TEXT, taskText, type Plan } from "@/lib/planning/format";

/** Rules a well-formed plan must also meet. An "error" blocks approval; a "warning" is for the reviewer to judge. */
export type Issue = { level: "error" | "warning"; code: string; item: string | null; message: string };

export const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
export const sameTitle = (s: string) => words(s).join(" ");
/** 0..1: how many words two titles share. */
export function similarity(a: Set<string>, b: Set<string>) {
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared || 1);
}
const VAGUE = /^(work on|fix everything|make it better|finish|improve|do|build|test|design|develop|implement)(\s+(the|a|all|on))?(\s+[\p{L}\p{N}-]+)?\.?$/iu;
const STOP = new Set(["the", "a", "an", "and", "or", "of", "for", "to", "in", "on", "with", "any", "no", "not", "is", "are"]);

/** The tasks of one circular chain, or null. Iterative, so a long chain can't exhaust the stack. */
export function findCycle(edges: Map<string, string[]>): string[] | null {
  const state = new Map<string, 1 | 2>();
  for (const start of edges.keys()) {
    if (state.has(start)) continue;
    const path: { key: string; next: number }[] = [{ key: start, next: 0 }];
    state.set(start, 1);
    while (path.length) {
      const top = path[path.length - 1], to = edges.get(top.key)?.[top.next++];
      if (to === undefined) { state.set(top.key, 2); path.pop(); continue; }
      if (state.get(to) === 1) return [...path.slice(path.findIndex((p) => p.key === to)).map((p) => p.key), to];
      if (!state.has(to) && edges.has(to)) { state.set(to, 1); path.push({ key: to, next: 0 }); }
    }
  }
  return null;
}

export function checkPlan(plan: Plan): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue["level"], code: string, item: string | null, message: string) => issues.push({ level, code, item, message });
  const milestones = new Map<string, Plan["milestones"][number]>(), tasks = new Map<string, Plan["tasks"][number]>();
  for (const m of plan.milestones) { if (milestones.has(m.key)) add("error", "duplicate_key", m.key, `Two milestones use the key ${m.key}.`); milestones.set(m.key, m); }
  for (const t of plan.tasks) { if (tasks.has(t.key)) add("error", "duplicate_key", t.key, `Two tasks use the key ${t.key}.`); tasks.set(t.key, t); }
  if (!plan.tasks.length) add("error", "no_tasks", null, "The plan has no tasks.");

  const perMilestone = new Map<string, number>(), titles = new Map<string, string>();
  for (const t of plan.tasks) {
    if (t.milestoneKey) {
      if (!milestones.has(t.milestoneKey)) add("error", "missing_milestone", t.key, `${t.key} belongs to milestone ${t.milestoneKey}, which is not in the plan.`);
      perMilestone.set(t.milestoneKey, (perMilestone.get(t.milestoneKey) ?? 0) + 1);
      const limit = milestones.get(t.milestoneKey)?.dueDate;
      if (limit && t.dueAt && t.dueAt.slice(0, 10) > limit) add("warning", "late_task", t.key, `${t.key} is due after its milestone (${limit}).`);
    } else if (plan.milestones.length) add("warning", "no_milestone", t.key, `${t.key} has no milestone.`);
    if (new Set(t.dependsOn).size !== t.dependsOn.length) add("warning", "duplicate_dependency", t.key, `${t.key} lists the same dependency twice; it counts once.`);
    for (const d of new Set(t.dependsOn)) {
      if (d === t.key) add("error", "self_dependency", t.key, `${t.key} depends on itself.`);
      else if (!tasks.has(d)) add("error", "missing_dependency", t.key, `${t.key} depends on ${d}, which is not in this plan.`);
      else if (t.dueAt && tasks.get(d)!.dueAt && tasks.get(d)!.dueAt!.slice(0, 10) > t.dueAt.slice(0, 10)) add("warning", "order", t.key, `${t.key} is due before ${d}, which it depends on.`);
    }
    if (taskText(t).length > TASK_TEXT) add("error", "too_long", t.key, `${t.key}: the description and acceptance criteria together are longer than ${TASK_TEXT} characters.`);
    if (!t.acceptanceCriteria.length) add("warning", "no_criteria", t.key, `${t.key} has no acceptance criteria.`);
    if (VAGUE.test(t.title.trim())) add("warning", "vague", t.key, `${t.key}: the title "${t.title}" does not say what will be delivered.`);
    if (t.basis === "ASSUMPTION") add("warning", "assumption", t.key, `${t.key} is an assumption. Confirm it is part of the agreed scope.`);
    const same = sameTitle(t.title);
    if (titles.has(same)) add("warning", "duplicate_title", t.key, `${t.key} has the same title as ${titles.get(same)}.`); else titles.set(same, t.key);
    const own = new Set(words(`${t.title} ${t.description}`));
    const excluded = plan.scope.excluded.find((x) => { const w = [...new Set(words(x))].filter((v) => !STOP.has(v)); return w.length > 0 && w.every((v) => own.has(v)); });
    if (excluded) add("warning", "out_of_scope", t.key, `${t.key} may be out of scope: the plan excludes "${excluded}".`);
  }
  const cycle = findCycle(new Map(plan.tasks.map((t) => [t.key, [...new Set(t.dependsOn)].filter((d) => d !== t.key)])));
  if (cycle) add("error", "cycle", cycle[0], `These tasks wait for each other in a circle: ${cycle.join(" → ")}.`);
  for (const m of plan.milestones) {
    if (!perMilestone.get(m.key)) add("warning", "empty_milestone", m.key, `Milestone ${m.key} has no tasks.`);
    if (milestoneText(m).length > MILESTONE_TEXT) add("error", "too_long", m.key, `${m.key}: the description, objective and acceptance criteria together are longer than ${MILESTONE_TEXT} characters.`);
  }
  for (const d of plan.deliverables) {
    if (!d.taskKeys.some((k) => tasks.has(k))) add("warning", "uncovered_deliverable", d.key, `No task is linked to the deliverable "${d.title}".`);
  }
  return issues;
}
