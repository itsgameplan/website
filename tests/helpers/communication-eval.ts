/**
 * Runs every labelled message (tests/fixtures/communication-scenarios.ts) through the real pipeline on an in-memory
 * database and compares the result with the label. With the rule-based mock this measures GamePlan's own code
 * (registration, quotes, scope, duplicates, policy, execution); only a live run says anything about Claude.
 */
import { COMM_SCENARIOS, type CommScenario } from "../fixtures/communication-scenarios";
import { addClient, addWorkspace, CLIENT, connect, emailThread, FORM_TABLE, reply, suggestionsOf } from "./communication";
import { addDemoTables, installTestDatabase } from "./pglite-pool";
import { addUser, enableAll } from "./seed";
import { asJson } from "./intel";

type Db = Awaited<ReturnType<typeof installTestDatabase>>;
export type CommResult = {
  id: string; category: string; lang: string; expected: number; found: number; produced: number; correct: number;
  autoCreated: number; autoCreatedRight: number; autoWrong: number; autoExpected: number; linkedRight: number; linkedExpected: number;
  scopeExpected: string | null; scopeGot: string | null; association: boolean | null; duplicates: number; calls: number; inputTokens: number; outputTokens: number; costMicros: number; aiMs: number; ms: number; issues: string[];
};
export type Ratio = { num: number; den: number; value: number | null };
const ratio = (num: number, den: number): Ratio => ({ num, den, value: den ? num / den : null });

async function reset(db: Db) {
  const { rows } = await db.pool.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('user','app_user_role')`);
  await db.pool.query(`TRUNCATE ${rows.map((r) => `"${String(r.tablename)}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

export async function runScenario(db: Db, s: CommScenario): Promise<CommResult> {
  const { pool } = db;
  const { analyzeThread, analyzeDiscussion } = await import("@/lib/intelligence/analysis");
  const { commentSaved, registerEnquiry } = await import("@/lib/intelligence/events");
  const { matchThread } = await import("@/lib/intelligence/matching-store");
  await reset(db);
  await addUser(pool, "pm", "PROJECT_MANAGER", "Mona PM");
  const members = [{ id: "pm", canEdit: true, finance: true }], { id: project } = await addWorkspace(pool, s.id.toLowerCase(), members, { plan: s.plan, tasks: s.tasks });
  const other = s.secondProject ? (await addWorkspace(pool, `${s.id.toLowerCase()}-b`, members)).id : null;
  const client = await addClient(pool, project), conn = await connect(pool);
  const r: CommResult = { id: s.id, category: s.category, lang: s.lang, expected: 0, found: 0, produced: 0, correct: 0, autoCreated: 0, autoCreatedRight: 0, autoWrong: 0, autoExpected: s.truth.auto?.length ?? 0, linkedRight: 0, linkedExpected: s.truth.linked?.length ?? 0,
    scopeExpected: s.truth.scope ?? null, scopeGot: null, association: null, duplicates: 0, calls: 0, inputTokens: 0, outputTokens: 0, costMicros: 0, aiMs: 0, ms: 0, issues: [] };

  let thread: string | null = null;
  const send = async (messages: CommScenario["messages"], last: boolean) => {
    if (s.channel === "EMAIL") {
      if (!thread) {
        thread = await emailThread(pool, conn, null, messages);
        // does the matching find the right project, and does it stay out of an unclear one?
        const match = await matchThread(thread), auto = match?.autoAssign ?? [], best = match?.candidates[0]?.projectId;
        r.association = messages[0].from === "stranger" || other ? auto.length === 0 : best === project && auto.every((p) => p === project);
        for (const p of [project, ...(other ? [other] : [])]) await pool.query(`INSERT INTO project_email_link(project_id,thread_id,status,source,score,shared,decided_at) VALUES($1,$2,'CONFIRMED','MANUAL',100,true,now())
          ON CONFLICT(project_id,thread_id) DO UPDATE SET status='CONFIRMED', shared=true, decided_at=now()`, [p, thread]);
      } else for (const m of messages) await reply(pool, conn, thread, m);
    } else if (s.channel === "ENQUIRY") {
      for (const m of messages) {
        const { rows } = await pool.query(`INSERT INTO form_message(name,email,message) VALUES('Pat',$1,$2) RETURNING id, created_at`, [CLIENT, m.body]);
        await registerEnquiry({ id: Number(rows[0].id), email: CLIENT, message: m.body, createdAt: (rows[0].created_at as Date).toISOString() }, project, "pm");
      }
    } else for (const m of messages) {
      const { rows } = await pool.query(`INSERT INTO project_comment(project_id,body,${s.channel === "TEAM" ? "author_id" : "client_author_id"},client_visible) VALUES($1,$2,$3,$4) RETURNING id`, [project, m.body, s.channel === "TEAM" ? "pm" : client.id, s.channel !== "TEAM"]);
      await commentSaved(project, String(rows[0].id));
      r.association = true; // the portal and the project page fix the project themselves
    }
    if (last && s.revoke === "AI_PERMISSION") await pool.query(`UPDATE email_sync_preference SET allow_ai_processing=false`);
    if (last && s.revoke === "UNSHARED") await pool.query(`UPDATE project_email_link SET shared=false`);
    if (last && s.revoke === "COMMENT_DELETED") await pool.query(`UPDATE project_comment SET deleted_at=now()`);
    if (last && s.revoke === "ARCHIVED") await pool.query(`UPDATE project SET archived=true`);
    if (thread) await analyzeThread(thread, project); else await analyzeDiscussion(project);
  };
  if (s.earlier) await send(s.earlier, false);
  const before = new Set((await suggestionsOf(pool, project)).map((x) => String(x.id)));
  const usageBefore = Number((await pool.query(`SELECT COALESCE(max(id),0) AS n FROM ai_usage_record`)).rows[0].n), started = performance.now();
  await send(s.messages, true);
  r.ms = performance.now() - started;

  const rows = (await suggestionsOf(pool, project)).filter((x) => !before.has(String(x.id)) && x.status !== "SUPERSEDED");
  const text = (x: Record<string, unknown>) => [x.title, asJson<{ title?: string }>(x.original_payload)?.title ?? "", ...(asJson<{ quote: string }[]>(x.evidence) ?? []).map((e) => e.quote)].join(" ");
  const left = [...rows], take = (f: (x: Record<string, unknown>) => boolean) => { const i = left.findIndex(f); return i < 0 ? null : left.splice(i, 1)[0]; };
  const done = (x: Record<string, unknown>) => x.automatic === "APPLIED";
  r.produced = rows.length;
  r.autoCreated = rows.filter((x) => done(x) && x.type === "CREATE_TASK").length;
  r.expected = r.autoExpected + r.linkedExpected + (s.truth.review?.length ?? 0);
  for (const want of s.truth.auto ?? []) {
    const hit = take((x) => done(x) && x.type === "CREATE_TASK" && want.test(text(x)));
    if (hit) { r.autoCreatedRight++; r.found++; r.correct++; r.scopeGot ??= String(hit.scope); continue; }
    const waiting = take((x) => ["CREATE_TASK", "FLAG_SCOPE_CHANGE"].includes(String(x.type)) && want.test(text(x)));
    if (waiting) { r.found++; r.correct++; r.scopeGot ??= String(waiting.scope); }
    r.issues.push(waiting ? `waits instead of being created: ${want.source} (${waiting.type}: ${(waiting.review_reasons as string[]).join(", ")})` : `missed: ${want.source}`);
  }
  for (const want of s.truth.linked ?? []) {
    const hit = take((x) => x.type === "LINK_TO_TASK" && String(x.target_task ?? "").toLowerCase().includes(want.toLowerCase()));
    if (hit) { r.linkedRight++; r.found++; r.correct++; } else r.issues.push(`not linked to: ${want}`);
  }
  for (const want of s.truth.review ?? []) {
    const hit = take((x) => !done(x) && (want as string[]).includes(String(x.type)));
    if (hit) { r.found++; r.correct++; r.scopeGot ??= String(hit.scope); } else r.issues.push(`missed: ${want.join(" or ")}`);
  }
  for (const x of left) { r.issues.push(`${done(x) ? "WRONG AUTOMATIC ACTION" : "extra suggestion"}: ${x.type} "${String(x.title).slice(0, 60)}"`); if (done(x)) r.autoWrong++; }
  if (r.scopeExpected && r.scopeGot !== r.scopeExpected) r.issues.push(`scope ${r.scopeGot ?? "not judged"}, expected ${r.scopeExpected}`);
  const { similarity } = await import("@/lib/intelligence/messages-text");
  const titles = (await pool.query(`SELECT title FROM project_task WHERE project_id=$1`, [project])).rows.map((t) => String(t.title));
  r.duplicates = titles.filter((t, i) => titles.slice(0, i).some((u) => similarity(t, u) >= 0.75)).length;
  if (r.duplicates) r.issues.push("duplicate tasks");
  const usage = (await pool.query(`SELECT count(*)::int AS n, COALESCE(sum(input_tokens),0)::int AS i, COALESCE(sum(output_tokens),0)::int AS o, COALESCE(sum(cost_usd_micros),0)::int AS c, COALESCE(sum(duration_ms),0)::int AS d FROM ai_usage_record WHERE id > $1`, [usageBefore])).rows[0];
  Object.assign(r, { calls: usage.n, inputTokens: usage.i, outputTokens: usage.o, costMicros: usage.c, aiMs: usage.d });
  return r;
}

export function summarise(results: CommResult[]) {
  const sum = (f: (r: CommResult) => number) => results.reduce((n, r) => n + f(r), 0);
  const dupes = results.filter((r) => ["repeated request", "quoted history", "existing task", "possible duplicate", "finished work again"].includes(r.category));
  const scoped = results.filter((r) => r.scopeExpected), assoc = results.filter((r) => r.association !== null), asked = results.filter((r) => r.calls > 0);
  return {
    scenarios: results.length,
    precision: ratio(sum((r) => r.correct), sum((r) => r.produced)), recall: ratio(sum((r) => r.found), sum((r) => r.expected)),
    automaticPrecision: ratio(sum((r) => r.autoCreatedRight), sum((r) => r.autoCreated)), automaticRecall: ratio(sum((r) => r.autoCreatedRight), sum((r) => r.autoExpected)),
    duplicatePrevention: ratio(dupes.filter((r) => !r.duplicates && r.autoCreated <= r.autoExpected).length, dupes.length),
    scope: ratio(scoped.filter((r) => r.scopeGot === r.scopeExpected).length, scoped.length),
    association: ratio(assoc.filter((r) => r.association).length, assoc.length),
    wrongAutomatic: ratio(sum((r) => r.autoWrong), sum((r) => r.autoCreated + r.linkedRight) || 1),
    averageMs: sum((r) => r.ms) / results.length, averageAiMs: asked.length ? sum((r) => r.aiMs) / asked.length : 0,
    averageInput: asked.length ? sum((r) => r.inputTokens) / asked.length : 0, averageOutput: asked.length ? sum((r) => r.outputTokens) / asked.length : 0, averageCostUsd: asked.length ? sum((r) => r.costMicros) / asked.length / 1e6 : 0,
    withoutAi: results.length - asked.length,
  };
}

export async function runCommunicationEvaluation(opts: { live?: boolean; scenarios?: CommScenario[] } = {}) {
  enableAll();
  process.env.AI_AUTO_TASKS_ENABLED = "true";
  if (!opts.live) process.env.INTELLIGENCE_AI_PROVIDER = "mock";
  const db = await installTestDatabase();
  await addDemoTables(db.db);
  await db.pool.query(FORM_TABLE);
  const results: CommResult[] = [];
  try { for (const s of opts.scenarios ?? COMM_SCENARIOS) results.push(await runScenario(db, s)); }
  finally { await db.db.close(); delete (globalThis as { __gpPool?: unknown }).__gpPool; }
  return { results, summary: summarise(results) };
}
