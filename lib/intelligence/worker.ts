import { randomUUID } from "node:crypto";
import { pool } from "@/lib/db";
import { claim, defer, enqueue, fail, safeError, succeed, type Job, type JobKind } from "@/lib/intelligence/jobs";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { OAuthError } from "@/lib/intelligence/google-oauth";
import { GmailApiError } from "@/lib/intelligence/gmail-client";
import { AiBusyError, AiResponseError, AiUnavailableError, BudgetExceededError } from "@/lib/intelligence/ai/provider";

/**
 * Job runner. Runs from `npm run intelligence:worker` (a long-running process or a cron one-shot) or from the
 * authenticated tick endpoint. Page requests only enqueue; they never wait for Gmail or Claude.
 */
async function handle(job: Job) {
  const p = job.payload as Record<string, string>;
  switch (job.kind) {
    case "GMAIL_BACKFILL": return (await import("@/lib/intelligence/sync")).runBackfillPage(job.connection_id!);
    case "GMAIL_INCREMENTAL": return (await import("@/lib/intelligence/sync")).runIncremental(job.connection_id!);
    case "GMAIL_WATCH_RENEW": return (await import("@/lib/intelligence/sync")).renewWatch(job.connection_id!);
    case "GMAIL_RECONCILE_ALL": {
      const { rows } = await pool.query<{ id: string }>(`SELECT c.id FROM email_connection c JOIN app_user_role ur ON ur.user_id=c.user_id AND ur.disabled_at IS NULL WHERE c.status='ACTIVE'`);
      for (const r of rows) await enqueue("GMAIL_INCREMENTAL", { connectionId: r.id, idempotencyKey: `incremental:${r.id}` });
      return { connections: rows.length };
    }
    case "MATCH_THREAD": return (await import("@/lib/intelligence/matching-store")).matchThread(p.threadId);
    case "ANALYZE_THREAD": return (await import("@/lib/intelligence/analysis")).analyzeThread(p.threadId, p.projectId);
    // its own module (not suggestions.ts) so the worker never loads the project write services
    case "EXPIRE_SUGGESTIONS": return (await import("@/lib/intelligence/suggestion-cleanup")).expireSuggestions();
    case "FOLLOW_UP_SCAN": return (await import("@/lib/intelligence/followups")).scanFollowUps();
    case "DIGEST": return (await import("@/lib/intelligence/digest")).sendDigests((p.kind as "DAILY" | "WEEKLY" | "MANAGEMENT") ?? "DAILY");
    case "EMAIL_BRIEF": return (await import("@/lib/intelligence/email-inbox")).briefAndNotify(p.threadId);
    case "PROJECT_PLAN": return (await import("@/lib/planning/process")).processPlanImport(p.importId, job);
    case "ANALYZE_DISCUSSION": return (await import("@/lib/intelligence/analysis")).analyzeDiscussion(p.projectId);
    case "COMMUNICATION_SWEEP": return (await import("@/lib/intelligence/events")).sweepCommunication();
    case "RETENTION_SWEEP": return (await import("@/lib/intelligence/retention")).retentionSweep();
  }
}

function retryable(error: unknown) {
  if (error instanceof BudgetExceededError || error instanceof AiUnavailableError) return false;
  if (error instanceof AiResponseError) return error.retryable;
  if (error instanceof OAuthError) return !["revoked", "not_connected", "not_configured"].includes(error.code);
  if (error instanceof GmailApiError) return error.code !== "bad_request";
  return true;
}

export async function runJob(job: Job) {
  try {
    await handle(job);
    await succeed(job.id);
    return "succeeded" as const;
  } catch (error) {
    if (error instanceof BudgetExceededError || error instanceof AiBusyError) {
      // not a failure of the job: a few minutes when other calls are in the way, else until there is budget again
      const minutes = error instanceof AiBusyError || error.temporary ? 3 : error.scope === "daily" ? 6 * 60 : 24 * 60;
      await defer(job.id, minutes * 60_000, error);
      return "deferred" as const;
    }
    const dead = await fail(job, error, retryable(error));
    if (job.connection_id && job.kind.startsWith("GMAIL_")) {
      const { recordSyncFailure } = await import("@/lib/intelligence/sync");
      await recordSyncFailure(job.connection_id, safeError(error));
    }
    console.warn("[intelligence] job failed", { id: job.id, kind: job.kind, attempt: job.attempts, dead, error: safeError(error) });
    return dead ? ("dead" as const) : ("retry" as const);
  }
}

async function enqueueOnce(kind: JobKind, key: string, payload: Record<string, unknown> = {}, connectionId: string | null = null) {
  const seen = await pool.query(`SELECT 1 FROM intelligence_job WHERE idempotency_key=$1 LIMIT 1`, [key]);
  if (!seen.rowCount) await enqueue(kind, { idempotencyKey: key, payload, connectionId });
}

/** Enqueues recurring work for the current time buckets (safe to call from every tick). */
export async function scheduleRecurring(now = new Date()) {
  const flags = intelligenceFlags();
  if (!flags.projectIntelligence) return;
  const date = now.toISOString().slice(0, 10), hour = now.getUTCHours();
  const quarter = `${date}T${String(hour).padStart(2, "0")}:${String(Math.floor(now.getUTCMinutes() / 15) * 15).padStart(2, "0")}`;
  if (flags.gmail) {
    await enqueueOnce("GMAIL_RECONCILE_ALL", `reconcile:${quarter}`);
    if (flags.gmailPush) {
      const { rows } = await pool.query<{ connection_id: string }>(`SELECT s.connection_id FROM email_sync_state s JOIN email_connection c ON c.id=s.connection_id AND c.status='ACTIVE' WHERE s.watch_expiration IS NULL OR s.watch_expiration < now() + interval '2 days'`);
      for (const r of rows) await enqueueOnce("GMAIL_WATCH_RENEW", `watch:${r.connection_id}:${date}`, {}, r.connection_id);
    }
  }
  if (flags.claude && flags.suggestions) await enqueueOnce("COMMUNICATION_SWEEP", `communication:${quarter}`);
  await enqueueOnce("EXPIRE_SUGGESTIONS", `expire:${date}T${hour}`);
  if (hour % 6 === 0) await enqueueOnce("FOLLOW_UP_SCAN", `followups:${date}T${hour}`);
  if (hour >= 5) {
    await enqueueOnce("DIGEST", `digest:daily:${date}`, { kind: "DAILY" });
    await enqueueOnce("RETENTION_SWEEP", `retention:${date}`);
    if (now.getUTCDay() === 1) {
      await enqueueOnce("DIGEST", `digest:weekly:${date}`, { kind: "WEEKLY" });
      await enqueueOnce("DIGEST", `digest:management:${date}`, { kind: "MANAGEMENT" });
    }
  }
}

/** Processes ready jobs until none are left or the time budget is used. */
export async function runWorker(opts: { budgetMs?: number; maxJobs?: number; workerId?: string } = {}) {
  const workerId = opts.workerId ?? `w-${randomUUID().slice(0, 8)}`;
  const deadline = Date.now() + (opts.budgetMs ?? 25_000);
  const stats: Record<string, number> = { succeeded: 0, retry: 0, dead: 0, deferred: 0 };
  let processed = 0;
  const { projectIntelligence } = intelligenceFlags();
  const { runDueHosting } = await import("@/lib/hosting/reconcile");
  const { runDueTelemetry } = await import("@/lib/telemetry/aggregate"); // clients' products: runs whatever the AI switches say
  await scheduleRecurring();
  await (await import("@/lib/intelligence/sync")).closeStalledBackfills();
  // one at a time: a job claimed early would sit locked behind a slow one, and could be handed to a second worker
  while (Date.now() < deadline && processed < (opts.maxJobs ?? 50)) {
    // in turns, so many demos (or a slow Cloudflare) never hold up the mail, nor the other way round
    const demo = await runDueHosting(workerId);
    const [job] = projectIntelligence ? await claim(workerId, 1) : [];
    if (job) stats[await runJob(job)]++;
    const telemetry = await runDueTelemetry();
    if (!demo && !job && !telemetry) break;
    processed += Number(demo) + Number(Boolean(job)); // telemetry doesn't use up the number of jobs
  }
  return { processed, ...stats };
}
