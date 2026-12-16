import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { ownsDemo } from "@/lib/demo-access";
import { DemoError, dropImage, storeImage } from "@/lib/demos";
import { hostingFlags } from "@/lib/hosting/config";
import { cleanFolder } from "@/lib/hosting/detect";
import { inspectRepository } from "@/lib/hosting/repositories";
import { repositoryProblem, type RepositoryRow } from "@/lib/hosting/repository-problem";
import type { HostingState } from "@/lib/hosting/view";
import { wakeDemo } from "@/lib/hosting/wake";
import { isAdmin, PermissionError, type AppUser } from "@/lib/permissions";
import { transaction } from "@/lib/projects";

/**
 * What people can do with a demo deployed from GitHub. These functions only record what is wanted and wake the worker;
 * lib/hosting/reconcile.ts talks to Cloudflare, so no page ever waits for a build.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Input = Record<string, unknown>;

/** Build settings typed by an admin. They run in Cloudflare's isolated build, never here. */
function buildSettings(input: Input) {
  const buildCommand = typeof input.buildCommand === "string" ? input.buildCommand.trim().slice(0, 300) : "";
  const outputDir = cleanFolder(input.outputDir);
  if (/[\r\n\0]/.test(buildCommand)) throw new DemoError("The build command must be one line.", 400);
  if (outputDir === null) throw new DemoError("The output folder must be a path inside the project, e.g. dist.", 400);
  return { buildCommand, outputDir };
}

/** Is hosting ready to take a demo? Uses the last connection check, so it costs no request. */
async function assertReady(visibility: string) {
  const flags = hostingFlags();
  if (!flags.github || !flags.cloudflare) throw new DemoError("Deploying from GitHub is not set up yet. An admin can do this in Settings.", 409);
  const check = (await pool.query<{ ok: boolean; details: { access?: boolean; pin?: boolean } }>(`SELECT ok,details FROM hosting_check WHERE provider='cloudflare'`)).rows[0];
  if (!check?.ok) throw new DemoError("The Cloudflare connection has not been checked, or the check failed. An admin can check it in Settings.", 409);
  if (visibility === "PRIVATE" && !(check.details.access && check.details.pin)) throw new DemoError("Private demos need Cloudflare Access, which is not ready. An admin can check it in Settings.", 409);
}

export type NewHostedDemo = {
  title: string; description: string | null; image: File | null; folderId: string | null; ownerId: string | null;
  requestKey: unknown; repositoryId: unknown; branch: unknown; rootDir: unknown; visibility?: unknown; build?: Input | null;
};

/** A new demo from a repository. The same request sent twice gives the same demo, so a double click makes one site. */
export async function createHostedDemo(input: NewHostedDemo, user: AppUser) {
  const key = String(input.requestKey ?? "");
  if (!UUID.test(key)) throw new DemoError("Reload the page and try again.", 400);
  const made = async () => (await pool.query<{ demo_id: string }>(`SELECT demo_id FROM demo_hosting WHERE request_key=$1 AND created_by=$2`, [key, user.id])).rows[0];
  const before = await made();
  if (before) return { id: Number(before.demo_id), created: false };

  const visibility = input.visibility === "PUBLIC" ? "PUBLIC" : "PRIVATE";
  if (visibility === "PUBLIC" && !isAdmin(user)) throw new PermissionError("Only an admin can make a demo public.", 403);
  if (input.build && !isAdmin(user)) throw new PermissionError("Only an admin can change the build settings.", 403);
  await assertReady(visibility);
  // worked out again here: what the browser says about the repository is not trusted
  const found = await inspectRepository(input.repositoryId, input.branch, input.rootDir);
  const own = input.build ? buildSettings(input.build) : null;
  if (!found.detection.kind && !own) throw new DemoError(found.detection.reason ?? "This repository can't be deployed automatically.", 409);
  const kind = found.detection.kind ?? "STATIC"; // an admin's own settings only ever describe a static site
  const { buildCommand, outputDir } = own ?? found.detection;

  const imageKey = await storeImage(input.image);
  try {
    const id = await transaction(async (db) => {
      const demo = (await db.query<{ id: string }>(`INSERT INTO demo(title,url,description,image_key,folder_id,owner_id) VALUES($1,'',$2,$3,$4,$5) RETURNING id`,
        [input.title, input.description, imageKey, input.folderId, input.ownerId])).rows[0].id;
      await db.query(
        `INSERT INTO demo_hosting(demo_id,request_key,repository_id,branch,root_dir,framework,kind,build_command,output_dir,visibility,state_changed_by,resource_name,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$11)`,
        [demo, key, found.repository.id, found.branch, found.rootDir, found.detection.framework, kind, buildCommand, outputDir, visibility, user.id, `gpdemo-${demo}-${randomBytes(5).toString("hex")}`]);
      await db.query(`INSERT INTO demo_deployment(demo_id,trigger,branch,commit_sha,commit_message,initiated_by) VALUES($1,'FIRST',$2,$3,$4,$5)`, [demo, found.branch, found.commit.sha, found.commit.message, user.id]);
      return demo;
    });
    return { id: Number(id), created: true };
  } catch (error) {
    await dropImage(imageKey);
    const twin = (error as { code?: string }).code === "23505" ? await made() : null;
    if (twin) return { id: Number(twin.demo_id), created: false };
    throw error;
  }
}

type Locked = { state: HostingState; branch: string; title: string; owner_id: string | null; archived_at: Date | null; project_id: string | null; latest: string | null; running: boolean }
  & Pick<RepositoryRow, "available" | "archived" | "demo_allowed" | "installation_status">;

/** The demo's hosting under a row lock, with the access rule applied again inside the transaction. */
async function locked(db: PoolClient, demoId: string, user: AppUser) {
  const { rows } = await db.query<Locked>(
    `SELECT h.state,h.branch,d.title,d.owner_id,d.archived_at,c.project_id,r.available,r.archived,r.demo_allowed,i.status AS installation_status,
       (SELECT status FROM demo_deployment x WHERE x.demo_id=h.demo_id AND x.status<>'CANCELLED' ORDER BY COALESCE(x.provider_created_at,x.created_at) DESC,x.id DESC LIMIT 1) AS latest,
       EXISTS (SELECT 1 FROM demo_deployment x WHERE x.demo_id=h.demo_id AND x.provider_id IS NOT NULL AND x.status IN ('QUEUED','BUILDING')) AS running
     FROM demo_hosting h JOIN demo d ON d.id=h.demo_id JOIN github_repository r ON r.id=h.repository_id JOIN github_installation i ON i.id=r.installation_id
     LEFT JOIN project_conversion c ON c.demo_id=d.id WHERE h.demo_id=$1 FOR UPDATE OF h`, [demoId]);
  if (!rows[0] || !ownsDemo(user, rows[0].owner_id)) throw new DemoError("This demo is not deployed from GitHub.", 404);
  return rows[0];
}

/** A request that is still waiting is the same request (demo_deployment_waiting_idx). */
const queue = (db: PoolClient, demoId: string, trigger: "RETRY" | "REDEPLOY", branch: string, user: AppUser) =>
  db.query(`INSERT INTO demo_deployment(demo_id,trigger,branch,initiated_by) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [demoId, trigger, branch, user.id]);
const cancelWaiting = (db: PoolClient, demoId: string) =>
  db.query(`UPDATE demo_deployment SET status='CANCELLED', finished_at=now() WHERE demo_id=$1 AND provider_id IS NULL AND status='QUEUED'`, [demoId]);

export const HOSTING_ACTIONS = ["deploy", "disconnect", "reconnect", "unpublish", "publish", "delete"] as const;
export type HostingAction = (typeof HOSTING_ACTIONS)[number];

/** Which states an action may start from, the state it leads to, and what to say otherwise. */
const MOVES: Record<Exclude<HostingAction, "deploy">, { from: HostingState[]; to: HostingState; no: string }> = {
  disconnect: { from: ["ACTIVE"], to: "DISCONNECTED", no: "Only a published demo with updates on can be disconnected." },
  reconnect: { from: ["DISCONNECTED"], to: "ACTIVE", no: "This demo is not disconnected." },
  unpublish: { from: ["ACTIVE", "DISCONNECTED"], to: "UNPUBLISHED", no: "This demo is not published." },
  publish: { from: ["UNPUBLISHED"], to: "ACTIVE", no: "This demo is already published." },
  delete: { from: ["ACTIVE", "DISCONNECTED", "UNPUBLISHED"], to: "DELETING", no: "" },
};

export async function hostingAction(demoId: string, action: HostingAction, user: AppUser, confirm?: unknown) {
  if (!hostingFlags().cloudflare) throw new DemoError("Cloudflare is not set up, so this demo can't be changed right now.", 409);
  return transaction(async (db) => {
    const h = await locked(db, demoId, user);
    if (h.state === "DELETED") throw new DemoError("The hosting of this demo was deleted.", 409);
    if (action !== "delete") {
      if (h.state === "DELETING") throw new DemoError("The hosting of this demo is being deleted.", 409);
      if (h.archived_at) throw new DemoError("Restore the demo first.", 409);
    } else {
      if (h.project_id && !isAdmin(user)) throw new PermissionError("This demo became a project. Only an admin can delete its hosting.", 403);
      if (confirm !== h.title) throw new DemoError("Type the demo's title to confirm.", 400);
    }
    if (action === "deploy") {
      if (h.state !== "ACTIVE") throw new DemoError(h.state === "UNPUBLISHED" ? "Publish the demo first." : "Reconnect the repository first.", 409);
      if (h.running) throw new DemoError("A build is already running.", 409);
    } else if (h.state !== MOVES[action].to) { // asking twice is fine
      if (!MOVES[action].from.includes(h.state)) throw new DemoError(MOVES[action].no, 409);
      await db.query(`UPDATE demo_hosting SET state=$2, state_changed_by=$3, state_changed_at=now() WHERE demo_id=$1`, [demoId, MOVES[action].to, user.id]);
    }
    // pushes and settings were not built while it was off, so coming back builds the newest version
    if (action === "deploy" || action === "reconnect" || action === "publish") {
      const problem = repositoryProblem(h);
      if (problem && action !== "publish") throw new DemoError(problem, 409);
      if (!problem) await queue(db, demoId, h.latest === "FAILED" ? "RETRY" : "REDEPLOY", h.branch, user);
    }
    // the state above is stored before anything is removed at Cloudflare, so a stopped clean-up always continues
    if (action === "delete" || action === "unpublish") await cancelWaiting(db, demoId);
    await wakeDemo(demoId, db);
  });
}

const SETTINGS = `concat_ws('|',branch,root_dir,build_command,output_dir) AS settings`;

/** Branch, folder, build settings and privacy: admins only. New build settings start a new build. */
export async function configureHosting(demoId: string, input: Input, user: AppUser) {
  if (!isAdmin(user)) throw new PermissionError("Only an admin can change the deployment settings.", 403);
  const now = (await pool.query<{ repository_id: string; kind: string; branch: string; root_dir: string; build_command: string; output_dir: string; framework: string }>(`SELECT repository_id,kind,branch,root_dir,build_command,output_dir,framework FROM demo_hosting WHERE demo_id=$1 AND state NOT IN ('DELETING','DELETED')`, [demoId])).rows[0];
  if (!now) throw new DemoError("This demo has no hosting to change.", 404);
  const visibility = input.visibility === "PUBLIC" ? "PUBLIC" : "PRIVATE";
  // what was not sent stays as it is
  const build = buildSettings({ buildCommand: input.buildCommand ?? now.build_command, outputDir: input.outputDir ?? now.output_dir });
  const branch = input.branch || now.branch, rootDir = cleanFolder(input.rootDir ?? now.root_dir);
  if (branch === now.branch && rootDir === now.root_dir && build.buildCommand === now.build_command && build.outputDir === now.output_dir) {
    // privacy alone: closing a public demo must work even when GitHub can't be reached
    if (visibility === "PUBLIC" && !hostingFlags().cloudflare) throw new DemoError("Cloudflare is not set up.", 409);
    await pool.query(`UPDATE demo_hosting SET visibility=$2 WHERE demo_id=$1 AND state NOT IN ('DELETING','DELETED')`, [demoId, visibility]);
    await wakeDemo(demoId);
    return;
  }
  await assertReady(visibility);
  const found = await inspectRepository(now.repository_id, branch, input.rootDir ?? now.root_dir);
  if (now.kind === "WORKER" && found.detection.kind !== "WORKER") throw new DemoError(found.detection.reason ?? "This branch is no longer a server app. Make a new demo for it.", 409);
  if (now.kind === "STATIC" && found.detection.kind === "WORKER") throw new DemoError("This branch needs a server. Make a new demo for it.", 409);
  await transaction(async (db) => {
    const h = await locked(db, demoId, user);
    if (h.state === "DELETING" || h.state === "DELETED") throw new DemoError("The hosting of this demo is being deleted.", 409);
    const before = (await db.query<{ settings: string }>(`SELECT ${SETTINGS} FROM demo_hosting WHERE demo_id=$1`, [demoId])).rows[0].settings;
    const after = (await db.query<{ settings: string }>(`UPDATE demo_hosting SET branch=$2,root_dir=$3,build_command=$4,output_dir=$5,visibility=$6,framework=$7 WHERE demo_id=$1 RETURNING ${SETTINGS}`,
      [demoId, found.branch, found.rootDir, build.buildCommand, build.outputDir, visibility, found.detection.framework])).rows[0].settings;
    if (before !== after) {
      await cancelWaiting(db, demoId); // it was for the old settings
      if (h.state === "ACTIVE" && !h.archived_at) await queue(db, demoId, "REDEPLOY", found.branch, user);
    }
    await wakeDemo(demoId, db);
  });
}

/** Archive hides a demo from daily work and closes it to guests; everything recorded stays. Works for plain links too. */
export async function archiveDemo(demoId: string, archived: boolean, user: AppUser) {
  await transaction(async (db) => {
    const demo = (await db.query<{ archived_at: Date | null }>(`SELECT archived_at FROM demo WHERE id=$1 FOR UPDATE`, [demoId])).rows[0];
    if (!demo) throw new DemoError("Demo not found.", 404);
    if (Boolean(demo.archived_at) === archived) return;
    await db.query(`UPDATE demo SET archived_at=CASE WHEN $2::boolean THEN now() END WHERE id=$1`, [demoId, archived]);
    const hosted = (await db.query(`SELECT 1 FROM demo_hosting WHERE demo_id=$1`, [demoId])).rowCount;
    if (!hosted) return;
    const h = await locked(db, demoId, user);
    if (archived) await cancelWaiting(db, demoId);
    else if (h.state === "ACTIVE" && !repositoryProblem(h)) await queue(db, demoId, "REDEPLOY", h.branch, user);
    await wakeDemo(demoId, db);
  });
}
