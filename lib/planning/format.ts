import { z } from "zod";

/**
 * The Gameplan project plan format, version 1.0. The one definition behind uploads, the AI planner, the review screen,
 * the downloadable template and docs/project-planning/PROJECT_PLAN_SCHEMA.json (generated from here).
 * No server imports: the review screen uses it too.
 */
export const SCHEMA_VERSION = "1.0";
export const MAX_TASKS = 500, MAX_MILESTONES = 60;
export const TASK_TEXT = 3000, MILESTONE_TEXT = 2000; // what project_task / project_milestone accept

const text = (max: number) => z.string().trim().max(max);
const name = (max = 160) => z.string().trim().min(1).max(max);
export const keySchema = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/, "use letters, numbers, dots, dashes or underscores (at most 60)");
const refs = z.array(name(200)).max(30).default([]);
const criteria = z.array(name(500)).max(20).default([]);

const realDay = (v: string) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; };
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").refine(realDay, "this date does not exist");
/** A task's deadline: a day, or a timestamp with its offset (never one that depends on the server's time zone). */
const due = z.string().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) ? realDay(v)
  : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v) && realDay(v.slice(0, 10)) && !Number.isNaN(Date.parse(v)), "use YYYY-MM-DD, or a date and time with its offset, such as 2027-03-01T17:00:00+02:00");

export const milestoneSchema = z.strictObject({
  key: keySchema, title: name(), description: text(MILESTONE_TEXT).default(""), objective: text(1000).nullable().default(null),
  dueDate: day.nullable().default(null), acceptanceCriteria: criteria, sourceRefs: refs,
});
export const taskSchema = z.strictObject({
  key: keySchema, milestoneKey: keySchema.nullable().default(null), title: name(), description: text(TASK_TEXT).default(""),
  priority: z.enum(["LOW", "NORMAL", "HIGH"]).default("NORMAL"),
  weight: z.number().int("use a whole number").min(1).max(1000).default(3),
  ownerRole: text(80).nullable().default(null), dueAt: due.nullable().default(null),
  dependsOn: z.array(keySchema).max(50).default([]), acceptanceCriteria: criteria, sourceRefs: refs,
  /** EXPLICIT: asked for in the source. IMPLIED: needed to deliver it. ASSUMPTION: a guess somebody must confirm. */
  basis: z.enum(["EXPLICIT", "IMPLIED", "ASSUMPTION"]).default("EXPLICIT"),
});
const count = z.number().nonnegative().nullable().default(null);
/** What AI the client's product will use. Kept with the plan; it switches nothing on. */
const aiSchema = z.strictObject({
  enabled: z.boolean(), complexity: z.enum(["LOW", "MEDIUM", "HIGH", "COMPLEX"]).nullable().default(null), reason: text(1000).nullable().default(null),
  budgets: z.strictObject({ monthlyUsd: count, inputTokens: count, outputTokens: count }).nullable().default(null), intents: z.array(name(200)).max(50).default([]),
}).refine((a) => a.enabled || (a.complexity === null && a.reason === null && a.budgets === null && !a.intents.length), "when enabled is false, complexity, reason and budgets must be null and intents must be empty");

export const planSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION), planKey: keySchema, revision: z.number().int().min(1).max(100000).default(1),
  project: z.strictObject({ title: name(200), objective: text(2000).nullable().default(null) }),
  sources: z.array(z.strictObject({ key: keySchema, title: name(300) })).max(400).default([]),
  scope: z.strictObject({ approved: z.array(name(500)).max(200).default([]), excluded: z.array(name(500)).max(200).default([]) }).default({ approved: [], excluded: [] }),
  deliverables: z.array(z.strictObject({ key: keySchema, title: name(300), taskKeys: z.array(keySchema).max(200).default([]), sourceRefs: refs })).max(200).default([]),
  milestones: z.array(milestoneSchema).max(MAX_MILESTONES),
  tasks: z.array(taskSchema).max(MAX_TASKS),
  openQuestions: z.array(z.strictObject({ question: name(1000), relatesTo: z.array(keySchema).max(50).default([]) })).max(100).default([]),
  conflicts: z.array(z.strictObject({ description: name(1000), relatesTo: z.array(keySchema).max(50).default([]) })).max(100).default([]),
  ai: aiSchema.nullable().default(null),
});
export type Plan = z.infer<typeof planSchema>;
export type PlanTask = z.infer<typeof taskSchema>;
export type PlanMilestone = z.infer<typeof milestoneSchema>;

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
/** Shapes other tools commonly produce, turned into ours: "id" for "key", tasks inside their milestone, questions as plain text. */
function tidy(raw: Record<string, unknown>) {
  const rekey = (v: unknown) => { if (!isObject(v) || "key" in v || !("id" in v)) return v; const { id, ...rest } = v; return { key: id, ...rest }; };
  const out = { ...raw };
  const nested: unknown[] = [];
  if (Array.isArray(raw.milestones)) out.milestones = raw.milestones.map((m) => {
    const k = rekey(m);
    if (!isObject(k) || !Array.isArray(k.tasks)) return k;
    const { tasks, ...rest } = k;
    for (const t of tasks as unknown[]) { const own = rekey(t); nested.push(isObject(own) ? { milestoneKey: rest.key, ...own } : own); }
    return rest;
  });
  if (Array.isArray(raw.tasks) || nested.length) out.tasks = [...nested, ...(Array.isArray(raw.tasks) ? raw.tasks.map(rekey) : [])];
  for (const field of ["sources", "deliverables"]) if (Array.isArray(raw[field])) out[field] = (raw[field] as unknown[]).map(rekey);
  if (Array.isArray(raw.openQuestions)) out.openQuestions = raw.openQuestions.map((q) => (typeof q === "string" ? { question: q } : q));
  return out;
}

export type Parsed = { plan: Plan; errors?: undefined } | { plan?: undefined; errors: string[] };
/** Reads a plan; on failure says what is wrong and where, in words ("Task T2, weight: ..."). */
export function parsePlan(raw: unknown): Parsed {
  if (!isObject(raw)) return { errors: ["The plan must be one JSON object."] };
  if (raw.schemaVersion !== SCHEMA_VERSION) {
    return { errors: [raw.schemaVersion === undefined ? `This file has no "schemaVersion", so it is not a Gameplan project plan. Start from the template.` : `Plan format ${JSON.stringify(raw.schemaVersion).slice(0, 40)} is not supported. This version reads "${SCHEMA_VERSION}".`] };
  }
  const input = tidy(raw), r = planSchema.safeParse(input);
  if (r.success) return { plan: r.data };
  return { errors: r.error.issues.slice(0, 20).map((i) => {
    const [list, index, ...rest] = i.path, entry = Array.isArray(input[String(list)]) ? (input[String(list)] as unknown[])[Number(index)] : null;
    const label = list === "tasks" ? "Task" : list === "milestones" ? "Milestone" : null;
    const where = label && index !== undefined ? `${label} ${isObject(entry) && typeof entry.key === "string" ? entry.key.slice(0, 60) : Number(index) + 1}${rest.length ? `, ${rest.join(".")}` : ""}` : i.path.join(".") || "Plan";
    return `${where}: ${i.message}`;
  }) };
}

const bullets = (lead: string, items: string[]) => items.length ? `${lead}\n${items.map((c) => `- ${c}`).join("\n")}` : "";
/** The text stored on the task: its description, then what has to be true for it to be done. */
export const taskText = (t: Pick<PlanTask, "description" | "acceptanceCriteria">) => [t.description, bullets("Done when:", t.acceptanceCriteria)].filter(Boolean).join("\n\n");
export const milestoneText = (m: Pick<PlanMilestone, "description" | "objective" | "acceptanceCriteria">) => [m.description, m.objective ? `Objective: ${m.objective}` : "", bullets("Done when:", m.acceptanceCriteria)].filter(Boolean).join("\n\n");
