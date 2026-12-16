import { askStructured, parseEffort, sizeOf, structuredRequest } from "@/lib/intelligence/ai/client";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { AiResponseError, AiUnavailableError, meteredCall, type Billed, type CallSize } from "@/lib/intelligence/ai/provider";
import { AiPlanSchema, NotesSchema, type AiPlan, type Notes } from "@/lib/planning/ai-schema";
import { checkPlan } from "@/lib/planning/check";
import { mentionsDate } from "@/lib/planning/dates";
import { PlanError } from "@/lib/planning/errors";
import type { SourceText } from "@/lib/planning/documents";
import { parsePlan, SCHEMA_VERSION, type Plan } from "@/lib/planning/format";
import { NOTES_PROMPT, notesMessage, PLANNER_PROMPT, plannerMessage, type PreviousPlan } from "@/lib/planning/prompts";

/**
 * The planning engine: one call for the whole plan, plus one note-taking call per part when a document is too long for that,
 * plus at most one correction. Every answer goes through parsePlan and checkPlan; nothing here writes to the project.
 */
export const DIRECT_LIMIT = 120_000, PART_SIZE = 60_000;
const CALL_TIMEOUT = 6 * 60_000;
export type PlanContext = { projectId: string; projectTitle: string; userId: string | null; importId: string; planKey: string; previous: PreviousPlan | null };
type Stage = "reading" | "analyzing" | "validating";
export type Progress = { onStage: (s: Stage) => Promise<void>; saved: Record<string, Notes>; save: (part: string, notes: Notes) => Promise<void> };

export const planningAvailable = () => intelligenceFlags().claude;
const model = (kind: "plan" | "notes") => {
  const id = (kind === "plan" ? process.env.ANTHROPIC_PLANNING_MODEL || process.env.ANTHROPIC_REASONING_MODEL : process.env.ANTHROPIC_FAST_MODEL)?.trim();
  if (!id) throw new AiUnavailableError("No AI model is configured for planning.");
  return id;
};

/** Splits at section starts so every part keeps whole sections (a single huge section is cut at lines). */
export function splitParts(text: string, size = PART_SIZE) {
  const parts: string[] = [];
  let current = "", mark = "";
  for (const line of text.split("\n")) {
    const own = /^\[S\d+\]/.exec(line)?.[0];
    if (own) mark = own;
    if (current && (current.length + line.length > size || (own && current.length > size * 0.8))) { parts.push(current); current = own ? "" : `${mark} (continued)\n`; }
    for (let rest = line; ; rest = rest.slice(size)) { current += `${rest.slice(0, size)}\n`; if (rest.length <= size) break; parts.push(current); current = `${mark} (continued)\n`; }
  }
  if (current.trim()) parts.push(current);
  return parts;
}

async function ask<T extends Billed>(c: PlanContext, purpose: string, key: string, size: CallSize, call: () => Promise<T>) {
  const provider = intelligenceFlags().mockAi ? "mock" : "anthropic";
  return meteredCall({ projectId: c.projectId, userId: c.userId, analysisId: null, provider, purpose: `project_plan:${purpose}`, requestKey: `plan:${c.importId}:${key}` }, size, call);
}

async function generate(c: PlanContext, source: string, fix?: { answer: string; list: string[] }): Promise<AiPlan> {
  if (intelligenceFlags().mockAi) {
    const { mockPlan } = await import("@/lib/planning/mock");
    return (await ask(c, fix ? "review" : "generate", "plan", { model: "mock", text: source, maxOutputTokens: 1000 }, async () => ({ output: mockPlan(source, c.previous), model: "mock", usage: { inputTokens: Math.ceil(source.length / 4), outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0 } }))).output;
  }
  const params = structuredRequest({ model: model("plan"), maxTokens: 48_000, effort: parseEffort(process.env.ANTHROPIC_PLANNING_EFFORT, "medium"), system: PLANNER_PROMPT, user: plannerMessage(c.projectTitle, source, c.previous, fix), schema: AiPlanSchema });
  return (await ask(c, fix ? "review" : "generate", "plan", sizeOf(params), () => askStructured(params, AiPlanSchema, { refused: "The AI declined to plan from this document.", cutOff: "The plan became too long for one answer. Split the document into phases and import them one by one.", retryCutOff: false, timeoutMs: CALL_TIMEOUT }))).output;
}

async function condense(c: PlanContext, source: string, p: Progress) {
  const parts = splitParts(source), out: string[] = [];
  for (const [i, part] of parts.entries()) {
    const key = String(i);
    let notes = p.saved[key];
    if (!notes) {
      const params = structuredRequest({ model: model("notes"), maxTokens: 16_000, effort: parseEffort(process.env.ANTHROPIC_FAST_EFFORT, "low"), system: NOTES_PROMPT, user: notesMessage(part), schema: NotesSchema });
      notes = (await ask(c, "extract", `part-${key}`, sizeOf(params), () => askStructured(params, NotesSchema, { refused: "The AI declined to read this document.", cutOff: "One part of the document has too much detail to summarise. Upload it in smaller pieces.", retryCutOff: false, timeoutMs: CALL_TIMEOUT }))).output;
      await p.save(key, notes); // a retry continues with the next part instead of paying for this one again
    }
    out.push(`Part ${i + 1} of ${parts.length}`, ...notes.notes.map((n) => `[${n.section.replace(/[[\]]/g, "")}] ${n.kind}: ${n.text}`));
  }
  return out.join("\n");
}

const cut = (s: string | null | undefined, max: number) => { const t = (s ?? "").trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
/** The model's answer in our format. Whatever the source can't back up is taken out here, with a question in its place. */
export function toPlan(a: AiPlan, c: Pick<PlanContext, "projectTitle" | "planKey">, source: SourceText): unknown {
  const known = new Set(source.sections.map((s) => s.key)), questions = a.openQuestions.map((q) => ({ question: cut(q.question, 1000), relatesTo: q.relatesTo.slice(0, 50) }));
  const refs = (r: string[]) => [...new Set(r.map((x) => x.replace(/[[\]]/g, "").trim()).filter((x) => known.has(x)))].slice(0, 30);
  const list = (v: string[], max = 20, size = 500) => v.map((x) => cut(x, size)).filter(Boolean).slice(0, max);
  const date = (v: string | null, key: string) => {
    if (!v) return null;
    const iso = v.slice(0, 10);
    if (mentionsDate(source.text, iso)) return iso;
    questions.push({ question: `The AI suggested ${iso} as the deadline for ${key}, but the document does not state that date. What is the deadline?`, relatesTo: [key] });
    return null;
  };
  const taskKeys = new Set(a.tasks.map((t) => t.key));
  return {
    schemaVersion: SCHEMA_VERSION, planKey: c.planKey, revision: 1, project: { title: cut(c.projectTitle, 200), objective: cut(a.objective, 2000) || null },
    sources: source.sections.map((s) => ({ key: s.key, title: s.title || s.key })),
    scope: { approved: list(a.approvedScope, 200), excluded: list(a.excludedScope, 200) },
    deliverables: a.deliverables.slice(0, 200).map((d) => ({ key: d.key, title: cut(d.title, 300), taskKeys: d.taskKeys.filter((k) => taskKeys.has(k)).slice(0, 200), sourceRefs: refs(d.sourceRefs) })),
    milestones: a.milestones.map((m) => ({ key: m.key, title: cut(m.title, 160), description: cut(m.description, 900), objective: cut(m.objective, 400) || null, dueDate: date(m.dueDate, m.key), acceptanceCriteria: list(m.acceptanceCriteria, 5, 120), sourceRefs: refs(m.sourceRefs) })),
    tasks: a.tasks.map((t) => ({
      key: t.key, milestoneKey: t.milestoneKey || null, title: cut(t.title, 160), description: cut(t.description, 1500), priority: t.priority, weight: t.weight, ownerRole: cut(t.ownerRole, 80) || null,
      dueAt: date(t.dueAt, t.key), dependsOn: [...new Set(t.dependsOn)], acceptanceCriteria: list(t.acceptanceCriteria, 6, 220), sourceRefs: refs(t.sourceRefs), basis: t.basis,
    })),
    openQuestions: questions.slice(0, 100), conflicts: a.conflicts.map((x) => ({ description: cut(x.description, 1000), relatesTo: x.relatesTo.slice(0, 50) })).slice(0, 100),
    ai: a.productAi.enabled ? { enabled: true, complexity: a.productAi.complexity, reason: cut(a.productAi.reason, 1000) || null, budgets: null, intents: list(a.productAi.intents, 50, 200) } : { enabled: false, complexity: null, reason: null, budgets: null, intents: [] },
  };
}

export async function planFromText(c: PlanContext, source: SourceText, p: Progress): Promise<Plan> {
  if (!planningAvailable()) throw new AiUnavailableError("AI planning is not switched on.");
  let text = source.text;
  if (text.length > DIRECT_LIMIT) { await p.onStage("reading"); text = await condense(c, text, p); }
  await p.onStage("analyzing");
  let answer = await generate(c, text);
  for (let attempt = 0; ; attempt++) {
    if (!answer.enoughInformation || !answer.tasks.length) throw new PlanError("This document doesn't describe enough work to plan from. Add the deliverables and requirements, then try again.", 422);
    await p.onStage("validating");
    const parsed = parsePlan(toPlan(answer, c, source));
    const problems = parsed.errors ?? checkPlan(parsed.plan).filter((i) => i.level === "error").map((i) => i.message);
    if (!problems.length) return parsed.plan!;
    // one correction at most; after that a readable plan goes to the reviewer with its errors marked, anything else is refused
    if (attempt === 1) { if (parsed.plan) return parsed.plan; throw new AiResponseError("The AI returned a plan that doesn't follow the format. Nothing was created.", false); }
    answer = await generate(c, text, { answer: JSON.stringify(answer), list: problems.slice(0, 30) });
  }
}
