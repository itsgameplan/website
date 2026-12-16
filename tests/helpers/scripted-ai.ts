import type { AiSuggestion, ThreadAnalysis } from "@/lib/intelligence/ai/schemas";
import type { AnalysisInput } from "@/lib/intelligence/ai/prompt";
import { addWorkspace, connect, emailThread, FORM_TABLE, tasksOf } from "./communication";
import { addDemoTables, installTestDatabase } from "./pglite-pool";
import { addUser, enableAll } from "./seed";

/**
 * An AI whose answers the test writes itself, often wrong or hostile ones: what matters is what GamePlan does with them.
 * One database per test file; every test makes its own project.
 */
export type Answer = (input: AnalysisInput) => Partial<AiSuggestion>[] | (Omit<Partial<ThreadAnalysis>, "suggestions"> & { suggestions?: Partial<AiSuggestion>[] });
export const PHONE = "Please add a phone number field to the booking form.";
export const phone: Partial<AiSuggestion> = { title: "Add a phone number field to the booking form", intent: "NEW_REQUIREMENT" };
export const pm = { id: "pm", name: "Mona PM", email: "pm@gameplan.example", role: "PROJECT_MANAGER" as const };
export const dev = { id: "dev", name: "Dev", email: "dev@gameplan.example", role: "MEMBER" as const };
export const outsider = { id: "outsider", name: "Out", email: "outsider@gameplan.example", role: "PROJECT_MANAGER" as const };
export const boss = { id: "boss", name: "Boss", email: "boss@gameplan.example", role: "ADMIN" as const };
const FIXED = ["Design the rooms page", "Set up the photo gallery", "Fix newsletter signup confirmation", "Collect final hotel photos"];

export const lib = async () => ({ ...(await import("@/lib/intelligence/analysis")), ...(await import("@/lib/intelligence/automatic")), ...(await import("@/lib/intelligence/events")), ...(await import("@/lib/intelligence/suggestions")) });

export async function setup() {
  const saved = { ...process.env };
  enableAll();
  process.env.AI_AUTO_TASKS_ENABLED = "true";
  const db = await installTestDatabase(), { pool } = db;
  await addDemoTables(db.db);
  await pool.query(FORM_TABLE);
  await addUser(pool, "pm", "PROJECT_MANAGER", "Mona PM");
  await addUser(pool, "lead", "PROJECT_MANAGER", "Lea Lead");
  await addUser(pool, "dev", "MEMBER", "Dev");
  await addUser(pool, "outsider", "PROJECT_MANAGER", "Out");
  await addUser(pool, "boss", "ADMIN", "Boss");
  const conn = await connect(pool);
  let n = 0;
  const t = {
    db, pool, conn,
    /** what the AI was given since the last say() */
    seen: [] as AnalysisInput[],
    workspace: (opts: Parameters<typeof addWorkspace>[3] = {}) => addWorkspace(pool, `w${++n}`, [{ id: "pm", canEdit: true, finance: true }, { id: "lead", canEdit: true }, { id: "dev" }], opts),
    /** The next answers; null goes back to the rule-based mock. */
    async say(answer: Answer | Error | null) {
      const { setProviderForTests } = await import("@/lib/intelligence/ai/provider");
      t.seen = [];
      setProviderForTests(answer && {
        name: "mock", size: () => ({ model: "mock", text: "", maxOutputTokens: 10 }),
        analyzeThread: async (input: AnalysisInput) => {
          t.seen.push(input);
          if (answer instanceof Error) throw answer;
          const a = answer(input), given = Array.isArray(a) ? { suggestions: a } : a, e = [...input.emails].reverse().find((m) => m.isNew !== false) ?? input.emails[0];
          const fill = (s: Partial<AiSuggestion>) => ({
            type: "CREATE_TASK", title: "Task", description: "", evidence: [{ messageRef: e.ref, quote: e.text.split("\n")[0].slice(0, 200) }], reasoning: "", confidence: 0.95, priority: "NORMAL", risk: "LOW", targetTaskRef: null, targetMilestoneRef: null, proposedTitle: s.title ?? null,
            proposedDescription: null, proposedAssigneeRef: null, proposedDate: null, dateIsCommitment: null, proposedStatus: null, contradictions: [], scopeImpact: "IN_SCOPE", financialImpact: "NONE", commercialNote: null, intent: "CHANGE_REQUEST", scopeRefs: ["S2"],
            match: "NONE", similarTaskRef: null, clear: true, weight: 3, acceptanceCriteria: ["It works on a phone"], ...s,
          }) as AiSuggestion;
          const output = { relevant: true, categories: ["REQUEST"], summary: "A summary.", statements: [], safetyFlags: [], escalate: false, ...given, suggestions: (given.suggestions ?? []).map(fill) } as ThreadAnalysis;
          return { model: "mock", usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 }, output };
        },
      });
    },
    /** One email shared with the project, analysed. */
    async mail(project: string, body = PHONE, from: "client" | "team" | "stranger" = "client") {
      const thread = await emailThread(pool, conn, project, [{ body, from }]);
      return { thread, out: await (await lib()).analyzeThread(thread, project) };
    },
    /** A comment by a portal client, or by the team when `client` is null. */
    async comment(project: string, client: string | null, body: string) {
      const { rows } = await pool.query(`INSERT INTO project_comment(project_id,body,${client ? "client_author_id" : "author_id"},client_visible) VALUES($1,$2,$3,$4) RETURNING id`, [project, body, client ?? "pm", Boolean(client)]);
      await (await lib()).commentSaved(project, String(rows[0].id));
      return String(rows[0].id);
    },
    /** tasks that were not there at the start */
    created: async (project: string) => (await tasksOf(pool, project)).filter((x) => !FIXED.includes(String(x.title))),
    async fresh() {
      process.env.AI_AUTO_TASKS_ENABLED = "true";
      await t.say(null);
      await pool.query(`UPDATE email_sync_preference SET allow_ai_processing=true`);
      await pool.query(`UPDATE email_connection SET status='ACTIVE'`);
      await pool.query(`DELETE FROM project_notification`); // the hourly limit per person would otherwise carry over
    },
    async close() {
      (await import("@/lib/intelligence/ai/provider")).setProviderForTests(null);
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
      await db.db.close();
    },
  };
  return t;
}
export type Bench = Awaited<ReturnType<typeof setup>>;
