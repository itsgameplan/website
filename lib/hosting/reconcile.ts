import { DEMO_GUESTS } from "@/lib/demo-guest-sql";
import { randomUUID } from "node:crypto";
import { pool } from "@/lib/db";
import { hostingFlags } from "@/lib/hosting/config";
import { endSessions, hostingProvider, isProtected, protect, unprotect, type HostedApp, type HostingProvider, type ProviderBuild } from "@/lib/hosting/cloudflare";
import type { HostingKind } from "@/lib/hosting/detect";
import { ProviderError } from "@/lib/hosting/provider-error";
import { repositoryProblem, type RepositoryRow } from "@/lib/hosting/repository-problem";
import type { HostingState } from "@/lib/hosting/view";

/**
 * The background half of demo hosting. Each demo_hosting row is its own job: the worker takes one that is due, compares
 * what is wanted with what Cloudflare has, does the next steps, and says when to look again. Every step can be repeated,
 * so a restart, a timeout or a second worker continues where the last one stopped. Nothing is built on this server.
 */
type Row = RepositoryRow & {
  demo_id: string; title: string; archived_at: Date | null; state: HostingState; visibility: "PRIVATE" | "PUBLIC"; kind: HostingKind;
  repository_id: string; branch: string; root_dir: string; build_command: string; output_dir: string; created_by: string | null;
  resource_name: string; resource_id: string | null; host: string | null; access_app_id: string | null; applied_config: string | null; applied_access: string[] | null; configured_at: Date | null;
  exposed: boolean; live_deployment_id: string | null; pushed_commit: string | null; pushed_at: Date | null; failures: number; wake: string;
};
type Attempt = { id: string; dispatched_at: Date | null };

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const q = async <T,>(sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as T[];

/** The site itself is gone at Cloudflare (not: some other call answered 404). */
class HostingGone extends Error {}
const hosted = <T,>(call: Promise<T>) => call.catch((e): never => { throw e instanceof ProviderError && e.kind === "missing" ? new HostingGone() : e; });

/** Handles one demo that is due. False when there is nothing to do. */
export async function runDueHosting(worker = `h-${randomUUID().slice(0, 8)}`): Promise<boolean> {
  if (!hostingFlags().cloudflare) return false;
  // a worker that died gives its demo back after five minutes
  const [claimed] = await q<{ demo_id: string; wake: string }>(
    `UPDATE demo_hosting SET locked_at=now(), locked_by=$1 WHERE demo_id=(
       SELECT demo_id FROM demo_hosting WHERE due_at<=now() AND (locked_at IS NULL OR locked_at < now() - interval '5 minutes') ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING demo_id,wake`, [worker]);
  if (!claimed) return false;
  const [row] = await q<Row>(
    `SELECT r.*,h.*,d.title,d.archived_at,i.status AS installation_status
     FROM demo_hosting h JOIN demo d ON d.id=h.demo_id JOIN github_repository r ON r.id=h.repository_id JOIN github_installation i ON i.id=r.installation_id WHERE h.demo_id=$1`, [claimed.demo_id]);
  let due: number, problem: string | null = null;
  try { due = await reconcile(row); }
  catch (error) { ({ due, problem } = await failed(row, error)); }
  // `wake` moved = somebody changed the demo meanwhile, so look again at once
  await q(
    `UPDATE demo_hosting SET locked_at=NULL, locked_by=NULL, problem=$3,
       -- a request that still waits keeps its count, or quiet looks in between would let it wait for ever
       failures=CASE WHEN $3::text IS NOT NULL THEN failures+1 WHEN EXISTS (SELECT 1 FROM demo_deployment x WHERE x.demo_id=$1 AND x.provider_id IS NULL AND x.status='QUEUED') THEN failures ELSE 0 END,
       due_at=CASE WHEN state='DELETED' THEN NULL WHEN wake<>$4 THEN now() ELSE now() + $5::float8 * interval '1 millisecond' END WHERE demo_id=$1 AND locked_by=$2`,
    [row.demo_id, worker, problem, claimed.wake, due]);
  return true;
}

/** When to try again after a failure, and what to say. A waiting request ends after six tries, or at once when waiting can't help. */
async function failed(row: Row, error: unknown) {
  if (error instanceof HostingGone) {
    // forget the old site, so a redeploy makes a new one instead of failing for ever
    const problem = "The hosting was removed in Cloudflare. Redeploy to create it again.";
    await q(`UPDATE demo_hosting SET resource_id=NULL, host=NULL, applied_config=NULL, applied_access=NULL, live_deployment_id=NULL WHERE demo_id=$1`, [row.demo_id]);
    // the history stays, but none of it can be the live version of the next site
    await q(`UPDATE demo_deployment SET provider_created_at=NULL, status=CASE WHEN status IN ('QUEUED','BUILDING') THEN 'CANCELLED' ELSE status END WHERE demo_id=$1 AND provider_id IS NOT NULL`, [row.demo_id]);
    await q(`UPDATE demo SET url='' WHERE id=$1`, [row.demo_id]);
    await giveUp(row, problem);
    return { due: DAY, problem };
  }
  const known = error instanceof ProviderError ? error : null;
  if (!known) console.error("[hosting] demo", row.demo_id, error instanceof Error ? error.name : "error");
  const problem = known?.message ?? "Something went wrong. It will be tried again.";
  const tries = row.failures + 1, hopeless = Boolean(known && !known.retryable);
  if (hopeless || tries >= 6) await giveUp(row, problem);
  const wait = hopeless ? HOUR : Math.min(HOUR, 15 * SECOND * 2 ** (tries - 1));
  // whatever is wrong, a guest's access still ends on time
  return { due: Math.max(known?.retryAfterMs ?? 0, Math.min(wait, await untilGuestChange(row.demo_id))), problem };
}

/** Ends the request that was waiting, unless somebody made a new one meanwhile. The live version, if any, is untouched. */
async function giveUp(row: Row, why: string) {
  const ended = await q(`UPDATE demo_deployment SET status='FAILED', failure=$2, finished_at=now() WHERE demo_id=$1 AND provider_id IS NULL AND status='QUEUED'
    AND (SELECT wake FROM demo_hosting WHERE demo_id=$1)=$3 RETURNING id`, [row.demo_id, why, row.wake]);
  if (ended.length) await notify(row, "DEMO_FAILED", `${row.title} could not be deployed`);
}

/** Brings one demo in line with what is wanted; returns how long until the next look. */
async function reconcile(row: Row): Promise<number> {
  const provider = hostingProvider(row.kind);
  const app = (): HostedApp => ({
    resourceName: row.resource_name, resourceId: row.resource_id, repository: { id: String(row.repository_id), ownerId: String(row.owner_id), owner: row.owner, name: row.name },
    branch: row.branch, rootDir: row.root_dir, buildCommand: row.build_command, outputDir: row.output_dir,
  });
  if (row.state === "DELETING") { await cleanUp(row, provider, app()); return DAY; }

  const open = !row.archived_at && row.state !== "UNPUBLISHED", active = !row.archived_at && row.state === "ACTIVE";
  const auto = active && row.demo_allowed; // an admin who withdraws a repository also stops its pushes
  let [waiting]: (Attempt | undefined)[] = await q<Attempt>(`SELECT id,dispatched_at FROM demo_deployment WHERE demo_id=$1 AND provider_id IS NULL AND status='QUEUED'`, [row.demo_id]);
  const blocked = active ? repositoryProblem(row) : "The demo was taken offline before it was deployed.";
  if (waiting && blocked) { await giveUp(row, blocked); waiting = undefined; }

  if (!row.resource_id || !row.host) {
    if (!waiting) return DAY;
    const made = await provider.create(app());
    row.resource_id = made.resourceId; row.host = made.host; row.applied_config = null; row.applied_access = null;
    await q(`UPDATE demo_hosting SET resource_id=$2, host=$3, applied_config=NULL, applied_access=NULL WHERE demo_id=$1`, [row.demo_id, made.resourceId, made.host]);
  }
  // privacy first: nothing is built before Cloudflare confirmed who may open it
  const accessChanged = await syncAccess(row, open);

  const config = JSON.stringify([app().repository, row.branch, row.root_dir, row.build_command, row.output_dir, auto]);
  if (row.applied_config !== config) {
    await hosted(provider.configure(app(), auto));
    row.configured_at = new Date();
    await q(`UPDATE demo_hosting SET applied_config=$2, configured_at=$3 WHERE demo_id=$1`, [row.demo_id, config, row.configured_at]);
  }
  let builds = await hosted(provider.builds(app()));
  if (waiting && await dispatch(row, provider, app(), waiting, builds)) builds = await hosted(provider.builds(app()));
  const liveChanged = await record(row, builds);

  const pending = await q<{ age: number }>(`SELECT extract(epoch FROM now()-created_at)::float8*1000 AS age FROM demo_deployment WHERE demo_id=$1 AND status IN ('QUEUED','BUILDING')`, [row.demo_id]);
  if (pending.length) { const age = Math.min(...pending.map((p) => Number(p.age))); return age < 2 * MINUTE ? 10 * SECOND : age < 10 * MINUTE ? 20 * SECOND : MINUTE; }
  // GitHub told us about a push that Cloudflare has not started yet
  const unseen = auto && row.pushed_commit && row.pushed_at && Date.now() - row.pushed_at.getTime() < 10 * MINUTE
    && !(await q(`SELECT 1 FROM demo_deployment WHERE demo_id=$1 AND commit_sha=$2 LIMIT 1`, [row.demo_id, row.pushed_commit])).length;
  if (unseen) return 20 * SECOND;

  await checkPrivacy(row, open, accessChanged || liveChanged);
  if (row.exposed) return 5 * MINUTE; // the next look makes the rule again
  const usual = !auto ? DAY : hostingFlags().webhook ? 6 * HOUR : 15 * MINUTE;
  if (!open || row.visibility === "PUBLIC") return usual;
  return Math.min(usual, await untilGuestChange(row.demo_id));
}

/** Guests' access starts and ends on time, not at the next routine look. */
async function untilGuestChange(demoId: string) {
  const [next] = await q<{ ms: number | null }>(
    `SELECT (extract(epoch FROM min(t)-now())*1000)::float8 AS ms FROM (SELECT starts_at AS t FROM ${DEMO_GUESTS} a WHERE demo_id=$1 UNION ALL SELECT ends_at FROM ${DEMO_GUESTS} b WHERE demo_id=$1) w WHERE t>now()`, [demoId]);
  return next?.ms == null ? Infinity : Math.max(SECOND, Number(next.ms));
}

/** Who may open a private demo now: admins, the salesperson who looks after it, and guests (its own and its folder's) whose access is running. */
const allowedEmails = async (demoId: string) => (await q<{ email: string }>(
  `SELECT DISTINCT lower(email) AS email FROM (
     SELECT u.email FROM "user" u JOIN app_user_role a ON a.user_id=u.id AND a.disabled_at IS NULL WHERE a.role IN ('OWNER','ADMIN') OR (a.role='SALES' AND u.id=(SELECT owner_id FROM demo WHERE id=$1))
     UNION ALL SELECT email FROM ${DEMO_GUESTS} g WHERE demo_id=$1 AND starts_at<=now() AND ends_at>now()) e ORDER BY 1`, [demoId])).map((r) => r.email);

/** Applies who may open the site: nobody (offline), the people above, or everyone (public). True when it changed something. */
async function syncAccess(row: Row, open: boolean) {
  const wanted = !open ? [] : row.visibility === "PUBLIC" ? null : await allowedEmails(row.demo_id);
  // a site found open has lost its rule, whatever we noted, so the rule is made again
  const had = row.access_app_id && !row.exposed ? row.applied_access : null;
  if (wanted === null ? !row.access_app_id : had && had.length === wanted.length && wanted.every((e) => had.includes(e))) return false;
  const save = (list: string[] | null) => q(
    `UPDATE demo_hosting SET access_app_id=$2, applied_access=CASE WHEN $3::jsonb IS NULL THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text($3::jsonb)) END WHERE demo_id=$1`, [row.demo_id, row.access_app_id, list && JSON.stringify(list)]);
  if (wanted === null) {
    await unprotect(row.resource_name, row.access_app_id);
    row.access_app_id = null;
    await save(null);
    return true;
  }
  row.access_app_id = await protect(row.kind, row.resource_name, row.host!, row.access_app_id, wanted);
  // remembered before the next step, but as "not applied", so a stop in between repeats both
  if (!had) await save(null);
  // the list is only checked at sign-in, so somebody taken off it must also lose the visit they have open
  if (!had || had.some((e) => !wanted.includes(e))) await endSessions(row.access_app_id);
  await save(wanted);
  return true;
}

/** Sends the waiting request to Cloudflare, once. True when a build was started. */
async function dispatch(row: Row, provider: HostingProvider, app: HostedApp, waiting: Attempt, builds: ProviderBuild[]) {
  const known = new Set((await q<{ provider_id: string }>(`SELECT provider_id FROM demo_deployment WHERE demo_id=$1 AND provider_id IS NOT NULL`, [row.demo_id])).map((r) => r.provider_id));
  const fresh = builds.filter((b) => !known.has(b.id)), sent = waiting.dispatched_at;
  // a build already on its way (a push, or our own request whose answer was lost) is this one: never start a second.
  // One from before the last change of settings doesn't count, because it builds the old ones
  const twin = sent ? fresh.find((b) => b.createdAt.getTime() >= sent.getTime() - MINUTE) : fresh.find((b) => (b.status === "QUEUED" || b.status === "BUILDING") && b.createdAt.getTime() >= (row.configured_at?.getTime() ?? 0));
  if (twin) { await adopt(waiting.id, twin); return false; }
  if (sent && Date.now() - sent.getTime() < 3 * MINUTE) return false; // it may still appear
  await q(`UPDATE demo_deployment SET dispatched_at=now() WHERE id=$1`, [waiting.id]);
  try { await adopt(waiting.id, await hosted(provider.startBuild(app))); return true; }
  catch (error) {
    // a clear "no" means nothing was started; after a timeout we can't know, so the next look searches for it
    if (error instanceof ProviderError && error.kind !== "temporary") await q(`UPDATE demo_deployment SET dispatched_at=NULL WHERE id=$1`, [waiting.id]);
    throw error;
  }
}
/** A request cancelled meanwhile stays cancelled; record() then lists the build by itself. */
const adopt = (id: string, b: ProviderBuild) =>
  q(`UPDATE demo_deployment SET provider_id=$2, provider_created_at=$3, commit_sha=COALESCE($4,commit_sha), commit_message=COALESCE(NULLIF($5,''),commit_message) WHERE id=$1 AND status='QUEUED'`, [id, b.id, b.createdAt, b.commit, b.message]);

/** Copies what Cloudflare reports into the history and points "live" at the newest success. Repeats and late news change nothing. */
async function record(row: Row, builds: ProviderBuild[]) {
  const oldestFirst = [...builds].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const b of oldestFirst) {
    const [changed] = await q<{ status: string }>( // a finished attempt is final
      `INSERT INTO demo_deployment AS x (demo_id,provider_id,trigger,status,branch,commit_sha,commit_message,url,failure,provider_created_at,finished_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$10)
       ON CONFLICT (demo_id,provider_id) DO UPDATE SET status=EXCLUDED.status, commit_sha=COALESCE(EXCLUDED.commit_sha,x.commit_sha), commit_message=COALESCE(NULLIF(EXCLUDED.commit_message,''),x.commit_message),
         url=COALESCE(EXCLUDED.url,x.url), failure=EXCLUDED.failure, finished_at=EXCLUDED.finished_at
       WHERE x.status IN ('QUEUED','BUILDING') RETURNING x.status`,
      [row.demo_id, b.id, b.pushed ? "PUSH" : "REDEPLOY", b.status, row.branch, b.commit, b.message, b.url, b.failure, b.createdAt, b.finishedAt]);
    if (changed?.status === "FAILED" && b === oldestFirst.at(-1)) await notify(row, "DEMO_FAILED", `${row.title}: the latest version could not be deployed`);
  }
  // an attempt that Cloudflare no longer lists will never finish
  await q(`UPDATE demo_deployment SET status='CANCELLED', finished_at=now() WHERE demo_id=$1 AND status IN ('QUEUED','BUILDING') AND created_at < now() - interval '1 hour'
    AND provider_id IS NOT NULL AND provider_id NOT IN (SELECT jsonb_array_elements_text($2::jsonb))`, [row.demo_id, JSON.stringify(builds.map((b) => b.id))]);
  const before = row.live_deployment_id;
  const [{ live }] = await q<{ live: string | null }>(
    `UPDATE demo_hosting h SET live_deployment_id=(SELECT x.id FROM demo_deployment x WHERE x.demo_id=h.demo_id AND x.status='READY' AND x.provider_created_at IS NOT NULL
       ORDER BY x.provider_created_at DESC,x.id DESC LIMIT 1) WHERE demo_id=$1 RETURNING live_deployment_id AS live`, [row.demo_id]);
  row.live_deployment_id = live;
  if (live) await q(`UPDATE demo SET url=$2 WHERE id=$1 AND url<>$2`, [row.demo_id, `https://${row.host}/`]);
  if (live && !before) await notify(row, "DEMO_LIVE", `${row.title} is online`);
  return live !== before;
}

/** Asks as a stranger would. A private demo that opens anyway is shown as "Not private", and admins are told. */
async function checkPrivacy(row: Row, open: boolean, changed: boolean) {
  const mark = (exposed: boolean) => { row.exposed = exposed; return q(`UPDATE demo_hosting SET exposed=$2 WHERE demo_id=$1`, [row.demo_id, exposed]); };
  if (open && row.visibility === "PUBLIC") { if (row.exposed) await mark(false); return; }
  if (!row.live_deployment_id) return;
  const [live] = await q<{ url: string | null }>(`SELECT url FROM demo_deployment WHERE id=$1`, [row.live_deployment_id]);
  const answers = await Promise.all([`https://${row.host}/`, live?.url].filter((u): u is string => Boolean(u)).map(isProtected));
  if (answers.includes(false)) {
    // a new rule can take a moment to reach every Cloudflare location, so right after a change it is checked twice
    if (changed) throw new ProviderError("Cloudflare", "temporary", "Checking that the demo is private.");
    if (!row.exposed) { await mark(true); await notify(row, "DEMO_EXPOSED", `${row.title} is not private`, true); }
  } else if (row.exposed && answers.every((a) => a === true)) await mark(false);
}

/** Removes only what was made for this demo, privacy last. Our record of it goes only after Cloudflare confirmed each step. */
async function cleanUp(row: Row, provider: HostingProvider, app: HostedApp) {
  await provider.remove(app); // also without a resource_id: a stopped first attempt may have made it
  await unprotect(row.resource_name, row.access_app_id);
  await q(`UPDATE demo_deployment SET status='CANCELLED', finished_at=now() WHERE demo_id=$1 AND status IN ('QUEUED','BUILDING')`, [row.demo_id]);
  await q(`UPDATE demo SET url='' WHERE id=$1`, [row.demo_id]);
  await q(`UPDATE demo_hosting SET state='DELETED', resource_id=NULL, host=NULL, access_app_id=NULL, applied_access=NULL, applied_config=NULL, exposed=false WHERE demo_id=$1`, [row.demo_id]);
}

/** Tells the person who looks after the demo and the admin who made it; `admins` = every admin. */
const notify = (row: Row, kind: string, title: string, admins = false) => q(
  `INSERT INTO project_notification(user_id,kind,title,href) SELECT a.user_id,$2,$3,$4 FROM app_user_role a WHERE a.disabled_at IS NULL
     AND ((a.role IN ('OWNER','ADMIN') AND (a.user_id=$5 OR $6)) OR (a.role IN ('OWNER','ADMIN','SALES') AND a.user_id=(SELECT owner_id FROM demo WHERE id=$1)))`,
  [row.demo_id, kind, title.slice(0, 200), `/admin/demos?demo=${row.demo_id}`, row.created_by, admins]);
