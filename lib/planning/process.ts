import { pool } from "@/lib/db";
import { AiBusyError, AiResponseError, AiUnavailableError, BudgetExceededError } from "@/lib/intelligence/ai/provider";
import { claimByKey, touch, type Job } from "@/lib/intelligence/jobs";
import { planFromText, type Progress } from "@/lib/planning/ai";
import type { SourceText } from "@/lib/planning/documents";
import { PlanError } from "@/lib/planning/errors";
import type { PreviousPlan } from "@/lib/planning/prompts";

/** Background half of an AI import (job PROJECT_PLAN). Loads no project write service: its only output is a proposal. */
export const planJobKey = (importId: string) => `plan:${importId}`;

/** The message a person sees for a failed import, or null when trying again by itself makes sense. */
function explain(error: unknown) {
  if (error instanceof BudgetExceededError) return `${error.message} Try again later, ask an admin to raise the AI budget, or import a structured JSON plan, which needs no AI.`;
  if (error instanceof AiUnavailableError) return `${error.message} You can still import a structured JSON plan.`;
  if (error instanceof PlanError || (error instanceof AiResponseError && !error.retryable)) return error.message;
  return null;
}

export async function processPlanImport(importId: string, job: Job) {
  const { rows } = await pool.query<{ project_id: string; title: string; plan_key: string; source_text: string; sections: string; extracts: Progress["saved"]; created_by: string | null }>(
    `SELECT i.project_id, p.title, i.plan_key, i.source_text, i.extracts, i.created_by FROM project_plan_import i JOIN project p ON p.id=i.project_id AND p.archived=false WHERE i.id=$1 AND i.status='PROCESSING'`, [importId]);
  const row = rows[0];
  if (!row) return; // cancelled, finished by another worker, or the project was archived
  const started = Date.now(), text = row.source_text;
  const sections = [...text.matchAll(/^\[(S\d+)\] (.*)$/gm)].map((m) => ({ key: m[1], title: m[2] }));
  const setStage = async (stage: string) => { await touch(job.id); await pool.query(`UPDATE project_plan_import SET stage=$2, updated_at=now() WHERE id=$1 AND status='PROCESSING'`, [importId, stage]); };
  try {
    const last = await pool.query<{ proposal: { milestones: PreviousPlan["milestones"]; tasks: PreviousPlan["tasks"] } }>(`SELECT proposal FROM project_plan_import WHERE project_id=$1 AND plan_key=$2 AND status='APPLIED' ORDER BY revision DESC LIMIT 1`, [row.project_id, row.plan_key]);
    const old = last.rows[0]?.proposal;
    const previous = old ? { milestones: old.milestones.map(({ key, title }) => ({ key, title })), tasks: old.tasks.map(({ key, title, milestoneKey }) => ({ key, title, milestoneKey })) } : null;
    const plan = await planFromText({ projectId: row.project_id, projectTitle: row.title, userId: row.created_by, importId, planKey: row.plan_key, previous }, { text, sections } satisfies SourceText, {
      onStage: setStage, saved: row.extracts,
      save: async (part, notes) => { await touch(job.id); await pool.query(`UPDATE project_plan_import SET extracts = extracts || $2::jsonb WHERE id=$1`, [importId, JSON.stringify({ [part]: notes })]); },
    });
    await pool.query(`UPDATE project_plan_import SET status='READY', stage=NULL, error=NULL, original=$2::jsonb, proposal=$2::jsonb, version=version+1, processing_ms=$3, updated_at=now() WHERE id=$1 AND status='PROCESSING'`, [importId, JSON.stringify(plan), Date.now() - started]);
  } catch (error) {
    if (error instanceof AiBusyError) throw error; // the same call is still running elsewhere: the queue tries later
    const message = explain(error), giveUp = message ?? (job.attempts >= job.max_attempts ? error instanceof AiResponseError ? error.message : "The plan could not be prepared. Try again, or import a structured JSON plan." : null);
    if (!giveUp) throw error;
    await pool.query(`UPDATE project_plan_import SET status='FAILED', stage=NULL, error=$2, processing_ms=$3, updated_at=now() WHERE id=$1 AND status='PROCESSING'`, [importId, giveUp, Date.now() - started]);
    if (!message) throw error; // the queue records why
  }
}

/** Starts a just-queued import right away (after the response is sent). If this process dies, the worker picks the job up again. */
export async function startPlanJob(importId: string) {
  try {
    const job = await claimByKey(planJobKey(importId), "web");
    if (job) await (await import("@/lib/intelligence/worker")).runJob(job);
  } catch (error) { console.error("[planning] could not start the import", error instanceof Error ? error.name : "error"); }
}
