import type { Brief } from "../fixtures/planning-briefs";
import { checkPlan, words } from "@/lib/planning/check";
import type { Plan } from "@/lib/planning/format";

/** Scores a plan against what its brief must lead to. Deterministic, so two runs on the same plan agree. 0..1 where 1 is best. */
export function scorePlan(b: Brief, plan: Plan) {
  const text = plan.tasks.map((t) => new Set(words(`${t.title} ${t.description} ${t.acceptanceCriteria.join(" ")}`))), titles = plan.tasks.map((t) => new Set(words(t.title)));
  const issues = checkPlan(plan), has = (code: string) => issues.filter((i) => i.code === code).length, n = plan.tasks.length || 1;
  const dates = [...plan.tasks.map((t) => t.dueAt), ...plan.milestones.map((m) => m.dueDate)].flatMap((d) => (d ? [d.slice(0, 10)] : []));
  return {
    errors: issues.filter((i) => i.level === "error").length,
    coverage: b.covers.filter((g) => text.some((t) => g.some((w) => t.has(w)))).length / b.covers.length,
    excludedPlanned: b.excluded.filter((w) => titles.some((t) => t.has(w))).length,
    exclusionsKept: b.excluded.every((w) => plan.scope.excluded.some((x) => words(x).includes(w))),
    specific: 1 - has("vague") / n, withCriteria: 1 - has("no_criteria") / n, unique: 1 - has("duplicate_title") / n,
    milestonesUsed: 1 - has("empty_milestone") / (plan.milestones.length || 1),
    wrongDates: dates.filter((d) => !b.dates.includes(d)).length,
    conflictFound: !b.conflict || plan.conflicts.length > 0, questionsAsked: !b.questions || plan.openQuestions.length > 0,
    namedPeople: plan.tasks.filter((t) => /\b(mr|ms|mrs)\b|@/i.test(t.ownerRole ?? "")).length, aiRight: Boolean(plan.ai?.enabled) === Boolean(b.ai),
    sizeOk: n >= b.tasks[0] && n <= b.tasks[1], tasks: n, milestones: plan.milestones.length,
  };
}
