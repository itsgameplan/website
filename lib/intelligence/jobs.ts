import { pool } from "@/lib/db";

/**
 * Postgres-backed job queue (the repo had no background job system; see DECISION_LOG D-004).
 * Claims use FOR UPDATE SKIP LOCKED so several workers can run safely. Failures back off
 * exponentially; after max_attempts a job goes to DEAD (the dead-letter state) for the runbook.
 */
export const JOB_KINDS = [
  "GMAIL_BACKFILL", "GMAIL_INCREMENTAL", "GMAIL_WATCH_RENEW", "GMAIL_RECONCILE_ALL",
  "MATCH_THREAD", "ANALYZE_THREAD", "EXPIRE_SUGGESTIONS", "FOLLOW_UP_SCAN", "DIGEST", "RETENTION_SWEEP", "EMAIL_BRIEF", "PROJECT_PLAN", "ANALYZE_DISCUSSION", "COMMUNICATION_SWEEP",
] as const;
export type JobKind = (typeof JOB_KINDS)[number];
export type Job = { id: string; kind: JobKind; connection_id: string | null; payload: Record<string, unknown>; attempts: number; max_attempts: number };

export async function enqueue(kind: JobKind, opts: { connectionId?: string | null; payload?: Record<string, unknown>; idempotencyKey?: string; runAfter?: Date; maxAttempts?: number } = {}) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO intelligence_job(kind,connection_id,payload,idempotency_key,run_after,max_attempts) VALUES($1,$2,$3::jsonb,$4,$5,$6)
     ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL AND status IN ('QUEUED','RUNNING') DO NOTHING RETURNING id`,
    [kind, opts.connectionId ?? null, JSON.stringify(opts.payload ?? {}), opts.idempotencyKey ?? null, opts.runAfter ?? new Date(), opts.maxAttempts ?? 5]);
  return rows[0]?.id ?? null;
}

export async function claim(workerId: string, limit = 5): Promise<Job[]> {
  // a worker that died mid-job leaves it RUNNING; give it back after 15 minutes, unless it already used up its attempts
  await pool.query(`UPDATE intelligence_job SET status=CASE WHEN attempts >= max_attempts THEN 'DEAD' ELSE 'QUEUED' END, finished_at=CASE WHEN attempts >= max_attempts THEN now() END,
    last_error=CASE WHEN attempts >= max_attempts THEN 'The worker stopped during this job every time.' ELSE last_error END, locked_at=NULL, locked_by=NULL, updated_at=now()
    WHERE status='RUNNING' AND locked_at < now() - interval '15 minutes'`);
  const { rows } = await pool.query<Job>(
    `UPDATE intelligence_job SET status='RUNNING', locked_at=now(), locked_by=$1, attempts=attempts+1, updated_at=now()
     WHERE id IN (SELECT id FROM intelligence_job WHERE status='QUEUED' AND run_after <= now() ORDER BY run_after, id LIMIT $2 FOR UPDATE SKIP LOCKED)
     RETURNING id, kind, connection_id, payload, attempts, max_attempts`, [workerId, limit]);
  return rows.map((r) => ({ ...r, payload: typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload }));
}

/** Claims one queued job by its idempotency key, so a request that just queued it can start it without waiting for the worker. */
export async function claimByKey(key: string, workerId: string): Promise<Job | null> {
  const { rows } = await pool.query<Job>(`UPDATE intelligence_job SET status='RUNNING', locked_at=now(), locked_by=$2, attempts=attempts+1, updated_at=now()
    WHERE id=(SELECT id FROM intelligence_job WHERE idempotency_key=$1 AND status='QUEUED' AND run_after <= now() LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id, kind, connection_id, payload, attempts, max_attempts`, [key, workerId]);
  return rows[0] ? { ...rows[0], payload: typeof rows[0].payload === "string" ? JSON.parse(rows[0].payload) : rows[0].payload } : null;
}

/** A long job says it is still alive, so it isn't handed to another worker. */
export async function touch(id: string) { await pool.query(`UPDATE intelligence_job SET locked_at=now() WHERE id=$1 AND status='RUNNING'`, [id]); }

export async function succeed(id: string) {
  await pool.query(`UPDATE intelligence_job SET status='SUCCEEDED', finished_at=now(), locked_at=NULL, last_error=NULL, updated_at=now() WHERE id=$1 AND status='RUNNING'`, [id]);
}

/** Error text stored on jobs is short and never contains message bodies or tokens. */
export function safeError(error: unknown) {
  const name = error instanceof Error ? error.constructor.name : "Error";
  const message = error instanceof Error ? error.message : String(error);
  return `${name}: ${message}`.replace(/(ya29\.[\w-]+|1\/\/[\w-]+|sk-ant-[\w-]+|Bearer\s+\S+)/g, "[redacted]").slice(0, 300);
}

export async function fail(job: Job, error: unknown, retryable = true) {
  const dead = !retryable || job.attempts >= job.max_attempts;
  const delayMs = Math.min(6 * 3600_000, 30_000 * 2 ** (job.attempts - 1));
  await pool.query(`UPDATE intelligence_job SET status=$2, run_after=$3, locked_at=NULL, locked_by=NULL, last_error=$4, updated_at=now(), finished_at=CASE WHEN $2='DEAD' THEN now() ELSE NULL END WHERE id=$1 AND status='RUNNING'`,
    [job.id, dead ? "DEAD" : "QUEUED", new Date(Date.now() + delayMs), safeError(error)]);
  return dead;
}

/** Puts a claimed job back without using up an attempt (nothing is wrong with it, it just can't run now). */
export async function defer(id: string, delayMs: number, reason: unknown) {
  await pool.query(`UPDATE intelligence_job SET status='QUEUED', attempts=attempts-1, run_after=$2, last_error=$3, locked_at=NULL, locked_by=NULL, updated_at=now() WHERE id=$1 AND status='RUNNING'`,
    [id, new Date(Date.now() + delayMs), safeError(reason)]);
}

export async function cancelJobs(connectionId: string, kinds?: JobKind[]) {
  await pool.query(`UPDATE intelligence_job SET status='CANCELLED', updated_at=now(), finished_at=now() WHERE connection_id=$1 AND status='QUEUED' AND ($2::text[] IS NULL OR kind=ANY($2::text[]))`, [connectionId, kinds ?? null]);
}

export async function queueHealth() {
  const { rows } = await pool.query<{ status: string; kind: string; n: number }>(`SELECT status, kind, count(*)::int AS n FROM intelligence_job WHERE created_at > now() - interval '7 days' GROUP BY status, kind ORDER BY kind, status`);
  return rows;
}
