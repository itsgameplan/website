import { progressPercent, taskWeights } from "@/lib/progress";
import { sameTitle, similarity, words } from "@/lib/planning/check";
import { milestoneText, taskText, type Plan } from "@/lib/planning/format";

/**
 * Compares a plan with the project as it is now and as the last approved revision left it, and works out exactly what
 * approving would do. Pure: the review screen shows this result and approval carries out the same one.
 *
 * For every field: the plan didn't change it -> the live value stays (also when somebody edited it by hand);
 * only the plan changed it -> update; both did, or the task is done -> the live value stays unless the reviewer picks the plan's.
 */
export type LiveTask = { id: string; title: string; description: string; priority: string; weight: number; status: string; due: string | null; milestoneId: string | null };
export type LiveMilestone = { id: string; title: string; description: string; due: string | null };
export type Values = Record<string, string | number | null>;
export type LiveItem = { kind: "TASK" | "MILESTONE"; key: string; liveId: string | null; base: Values };
export type Live = { tasks: LiveTask[]; milestones: LiveMilestone[]; items: LiveItem[]; deps: { task: string; on: string }[] };
export type Review = { fields?: Record<string, "plan" | "keep">; items?: Record<string, "create" | "link" | "skip" | "delete" | "keep">; assignees?: Record<string, string> };
export type FieldChange = { field: string; from: string | number | null; to: string | number | null; state: "update" | "conflict" | "completed"; use: "plan" | "keep" };
export type ItemDiff = {
  ref: string; kind: "TASK" | "MILESTONE"; key: string; title: string; liveId: string | null; done: boolean;
  /** gone: created by an earlier revision and deleted by hand since. omitted: in the project but not in this revision. */
  status: "new" | "changed" | "unchanged" | "duplicate" | "gone" | "omitted";
  action: "create" | "update" | "none" | "link" | "skip" | "delete" | "keep";
  changes: FieldChange[]; similarTo: string | null;
};
export type Summary = { milestonesCreated: number; tasksCreated: number; milestonesUpdated: number; tasksUpdated: number; tasksDeleted: number; milestonesDeleted: number; linked: number; unassigned: number; conflicts: number; omitted: number; completedPreserved: number; newDependencies: number };
export type Diff = { items: ItemDiff[]; summary: Summary; progress: { now: number | null; after: number | null; totalWeight: number }; plannedWeight: number };

export const dueIso = (v: string | null) => (v == null ? null : new Date(v.length === 10 ? `${v}T00:00:00Z` : v).toISOString());
const depText = (keys: Iterable<string>) => [...new Set(keys)].sort().join(", ");
/** What a plan item gives its live record; stored as the base for the next revision. `milestone` is a plan key here. */
export const taskValues = (t: Plan["tasks"][number]): Values => ({ title: t.title, description: taskText(t), priority: t.priority, weight: t.weight, due: dueIso(t.dueAt), milestone: t.milestoneKey, dependencies: depText(t.dependsOn) });
export const milestoneValues = (m: Plan["milestones"][number]): Values => ({ title: m.title, description: milestoneText(m), due: m.dueDate });

export function comparePlan(plan: Plan, live: Live, review: Review = {}): Diff {
  const mapped = new Map(live.items.map((i) => [`${i.kind}:${i.key}`, i]));
  const keyOf = { TASK: new Map<string, string>(), MILESTONE: new Map<string, string>() };
  for (const i of live.items) if (i.liveId) keyOf[i.kind].set(i.liveId, i.key);
  const tasks = new Map(live.tasks.map((t) => [t.id, t])), milestones = new Map(live.milestones.map((m) => [m.id, m]));
  const depsOf = new Map<string, string[]>();
  for (const d of live.deps) { const k = keyOf.TASK.get(d.on); if (k) depsOf.set(d.task, [...(depsOf.get(d.task) ?? []), k]); }
  const items: ItemDiff[] = [];
  // a link lost because the other record was deleted is not a hand edit, and a record that stays deleted can't be linked to
  const gone = new Set(live.items.filter((i) => !i.liveId).map((i) => `${i.kind}:${i.key}`));
  const linked = (v: Values, lost: (ref: string) => boolean): Values => "dependencies" in v ? {
    ...v, milestone: v.milestone && lost(`MILESTONE:${v.milestone}`) ? null : v.milestone, dependencies: String(v.dependencies ?? "").split(", ").filter((k) => k && !lost(`TASK:${k}`)).join(", "),
  } : v;

  // an unplanned record with the very same title is the same work until the reviewer says otherwise
  const free = (kind: "TASK" | "MILESTONE", list: { id: string; title: string }[]) => {
    const byTitle = new Map<string, string[]>();
    for (const r of list) if (!keyOf[kind].has(r.id)) { const k = sameTitle(r.title); byTitle.set(k, [...(byTitle.get(k) ?? []), r.id]); }
    return (title: string) => byTitle.get(sameTitle(title))?.shift() ?? null;
  };
  const twinTask = free("TASK", live.tasks), twinMilestone = free("MILESTONE", live.milestones);
  const loose = live.tasks.filter((t) => !keyOf.TASK.has(t.id)).map((t) => ({ title: t.title, set: new Set(words(t.title)) }));

  const compare = (kind: "TASK" | "MILESTONE", key: string, title: string, next: Values, now: (id: string) => Values | null, done: (id: string) => boolean, twin: (title: string) => string | null) => {
    const ref = `${kind}:${key}`, item = mapped.get(ref), choice = review.items?.[ref];
    const common = { ref, kind, key, title, changes: [] as FieldChange[], similarTo: null as string | null, done: false };
    if (!item) {
      const same = twin(title);
      if (same) { items.push({ ...common, liveId: same, done: done(same), status: "duplicate", action: choice === "create" ? "create" : "link" }); return; }
      const own = new Set(words(title));
      const near = kind === "TASK" ? loose.find((l) => similarity(own, l.set) >= 0.7) : null;
      items.push({ ...common, liveId: null, status: "new", action: "create", similarTo: near?.title ?? null });
      return;
    }
    const current = item.liveId ? now(item.liveId) : null;
    if (!current) { items.push({ ...common, liveId: null, status: "gone", action: choice === "create" ? "create" : "skip" }); return; }
    const finished = done(item.liveId!);
    const wanted = linked(next, (r) => gone.has(r) && review.items?.[r] !== "create"), last = linked(item.base, (r) => gone.has(r));
    for (const field of Object.keys(wanted)) {
      const from = current[field] ?? null, to = wanted[field] ?? null, base = last[field] ?? null;
      if (to === from || to === base) continue;
      const state = finished ? "completed" : from === base ? "update" : "conflict";
      common.changes.push({ field, from, to, state, use: review.fields?.[`${ref}.${field}`] ?? (state === "update" ? "plan" : "keep") });
    }
    items.push({ ...common, done: finished, liveId: item.liveId, status: common.changes.length ? "changed" : "unchanged", action: common.changes.some((c) => c.use === "plan") ? "update" : "none" });
  };

  for (const m of plan.milestones) compare("MILESTONE", m.key, m.title, milestoneValues(m), (id) => { const r = milestones.get(id); return r ? { title: r.title, description: r.description, due: r.due } : null; }, () => false, twinMilestone);
  for (const t of plan.tasks) compare("TASK", t.key, t.title, taskValues(t), (id) => {
    const r = tasks.get(id);
    // a milestone outside the plan shows as its title, which never equals a plan key by accident ("#id")
    const milestone = r?.milestoneId == null ? null : keyOf.MILESTONE.get(r.milestoneId) ?? `#${r.milestoneId}`;
    return r ? { title: r.title, description: r.description, priority: r.priority, weight: r.weight, due: r.due, milestone, dependencies: depText(depsOf.get(id) ?? []) } : null;
  }, (id) => tasks.get(id)?.status === "DONE", twinTask);

  const inPlan = new Set(items.map((i) => i.ref));
  for (const i of live.items) {
    const ref = `${i.kind}:${i.key}`, record = i.liveId ? (i.kind === "TASK" ? tasks : milestones).get(i.liveId) : null;
    if (inPlan.has(ref) || !record) continue;
    const done = i.kind === "TASK" && tasks.get(i.liveId!)!.status === "DONE";
    items.push({ ref, kind: i.kind, key: i.key, title: record.title, liveId: i.liveId, done, status: "omitted", action: review.items?.[ref] === "delete" && !done ? "delete" : "keep", changes: [], similarTo: null });
  }

  // the project's progress if this were approved now: created tasks are TODO, done tasks stay done
  const weightOf = new Map(plan.tasks.map((t) => [t.key, t.weight])), byLive = new Map(items.filter((i) => i.kind === "TASK" && i.liveId && i.action !== "create").map((i) => [i.liveId!, i]));
  const after: { status: string; weight: number }[] = [];
  for (const t of live.tasks) {
    const i = byLive.get(t.id);
    if (i?.action === "delete") continue;
    const w = i?.changes.find((c) => c.field === "weight" && c.use === "plan");
    after.push({ status: t.status, weight: w ? Number(w.to) : t.weight });
  }
  const created = items.filter((i) => i.kind === "TASK" && i.action === "create");
  for (const i of created) after.push({ status: "TODO", weight: weightOf.get(i.key)! });
  const before = taskWeights(live.tasks), later = taskWeights(after);
  const n = (f: (i: ItemDiff) => boolean) => items.filter(f).length;
  const addedDeps = (i: ItemDiff) => {
    if (i.action === "create" || i.action === "link") return new Set(plan.tasks.find((t) => t.key === i.key)!.dependsOn).size;
    const c = i.changes.find((x) => x.field === "dependencies" && x.use === "plan");
    if (!c) return 0;
    const old = new Set(String(c.from ?? "").split(", "));
    return String(c.to ?? "").split(", ").filter((k) => k && !old.has(k)).length;
  };
  return {
    items, plannedWeight: plan.tasks.reduce((s, t) => s + t.weight, 0),
    progress: { now: before.progress, after: progressPercent(later.done, later.total), totalWeight: later.total },
    summary: {
      milestonesCreated: n((i) => i.kind === "MILESTONE" && i.action === "create"), tasksCreated: created.length,
      milestonesUpdated: n((i) => i.kind === "MILESTONE" && i.action === "update"), tasksUpdated: n((i) => i.kind === "TASK" && i.action === "update"),
      tasksDeleted: n((i) => i.kind === "TASK" && i.action === "delete"), milestonesDeleted: n((i) => i.kind === "MILESTONE" && i.action === "delete"),
      linked: n((i) => i.action === "link"), unassigned: created.filter((i) => !review.assignees?.[i.key]).length,
      conflicts: items.reduce((s, i) => s + i.changes.filter((c) => c.state !== "update").length, 0), omitted: n((i) => i.status === "omitted"),
      completedPreserved: n((i) => i.kind === "TASK" && i.done && i.action !== "update"),
      newDependencies: items.filter((i) => i.kind === "TASK").reduce((s, i) => s + addedDeps(i), 0),
    },
  };
}
