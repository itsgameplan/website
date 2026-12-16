import { pool } from "@/lib/db";
import { DemoError } from "@/lib/demos";
import { hostingFlags } from "@/lib/hosting/config";
import { cleanFolder, detect, type Detection } from "@/lib/hosting/detect";
import { branchHead, forgetToken, getInstallation, getRepository, listBranches, listFiles, listInstallations, listRepositories, readFile, type Commit, type Installation, type Repository } from "@/lib/hosting/github";
import { ProviderError } from "@/lib/hosting/provider-error";
import { transaction } from "@/lib/projects";
import { repositoryProblem, type RepositoryRow } from "@/lib/hosting/repository-problem";
import { wakeAll } from "@/lib/hosting/wake";

/** The connected GitHub account, its repositories, and which of them an admin approved for demos. */
const ID = /^[1-9]\d{0,17}$/;

/** A provider problem as the person asking sees it. */
export function asDemoError(error: unknown): never {
  if (error instanceof ProviderError) throw new DemoError(error.message, error.retryable ? 503 : error.kind === "missing" ? 404 : 409);
  throw error;
}
const requireGithub = () => { if (!hostingFlags().github) throw new DemoError("GitHub is not set up yet. An admin can do this in Settings.", 409); };

const statusOf = (i: Installation) => (i.suspended_at ? "SUSPENDED" : "CONNECTED");
const current = async () => (await pool.query<{ id: string; account_login: string; repository_selection: string; status: string; connected_at: Date; synced_at: Date | null }>(
  `SELECT id,account_login,repository_selection,status,connected_at,synced_at FROM github_installation WHERE status<>'DISCONNECTED' LIMIT 1`)).rows[0] ?? null;

/** GitHub accounts that installed our app. The app is private to the organisation, and an admin still picks the account by name. */
export async function availableAccounts() {
  requireGithub();
  return (await listInstallations()).map((i) => ({ id: i.id, login: i.account.login }));
}

export async function connectGithub(installationId: unknown, actor: string) {
  requireGithub();
  if (!ID.test(String(installationId))) throw new DemoError("Choose a GitHub account.", 400);
  const found = await getInstallation(String(installationId)); // asked as the app itself, so only a real installation of it answers
  await transaction(async (db) => {
    await db.query(`UPDATE github_installation SET status='DISCONNECTED' WHERE id<>$1 AND status<>'DISCONNECTED'`, [found.id]);
    await db.query(`INSERT INTO github_installation(id,account_login,repository_selection,status,connected_by) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT (id) DO UPDATE SET account_login=EXCLUDED.account_login, repository_selection=EXCLUDED.repository_selection, status=EXCLUDED.status, connected_by=EXCLUDED.connected_by, connected_at=now()`,
      [found.id, found.account.login, found.repository_selection, statusOf(found), actor]);
  });
  return syncRepositories();
}

/** Stops new demos and redeploys from this account. Demos already online stay online, and keep their approvals for a reconnect. */
export async function disconnectGithub() {
  const now = await current();
  if (!now) throw new DemoError("GitHub is not connected.", 409);
  await pool.query(`UPDATE github_installation SET status='DISCONNECTED' WHERE id=$1`, [now.id]);
  forgetToken(now.id);
}

async function saveRepositories(installationId: string, list: Repository[]) {
  const rows = list.map((r) => ({ id: r.id, owner_id: r.owner.id, owner: r.owner.login, name: r.name, private: r.private, default_branch: r.default_branch, archived: r.archived }));
  await pool.query(
    `INSERT INTO github_repository(id,installation_id,owner_id,owner,name,private,default_branch,archived)
     SELECT r.id,$1,r.owner_id,r.owner,r.name,r.private,r.default_branch,r.archived FROM jsonb_to_recordset($2::jsonb) AS r(id bigint,owner_id bigint,owner text,name text,private boolean,default_branch text,archived boolean)
     ON CONFLICT (id) DO UPDATE SET installation_id=EXCLUDED.installation_id, owner_id=EXCLUDED.owner_id, owner=EXCLUDED.owner, name=EXCLUDED.name, private=EXCLUDED.private,
       default_branch=EXCLUDED.default_branch, archived=EXCLUDED.archived, available=true, updated_at=now()`, [installationId, JSON.stringify(rows)]);
}

/** Reads the account and its repositories from GitHub again. New repositories start unapproved. */
export async function syncRepositories() {
  requireGithub();
  const now = await current();
  if (!now) throw new DemoError("Connect a GitHub account first.", 409);
  try {
    const account = await getInstallation(now.id);
    const status = statusOf(account);
    await pool.query(`UPDATE github_installation SET account_login=$2, repository_selection=$3, status=$4 WHERE id=$1 AND status<>'DISCONNECTED'`, [now.id, account.account.login, account.repository_selection, status]);
    if (status === "CONNECTED") {
      const list = await listRepositories(now.id);
      await saveRepositories(now.id, list);
      await pool.query(`UPDATE github_repository SET available=false, updated_at=now() WHERE installation_id=$1 AND available AND id NOT IN (SELECT value::bigint FROM jsonb_array_elements_text($2::jsonb))`, [now.id, JSON.stringify(list.map((r) => String(r.id)))]);
      await pool.query(`UPDATE github_installation SET synced_at=now() WHERE id=$1`, [now.id]);
    }
    await recordCheck("github", status === "CONNECTED", {});
    return githubState();
  } catch (error) {
    if (error instanceof ProviderError && (error.kind === "missing" || error.kind === "auth")) {
      forgetToken(now.id);
      // "missing": the app was uninstalled. "auth": our own key is wrong, so the account itself may be fine
      if (error.kind === "missing") await pool.query(`UPDATE github_installation SET status='REVOKED' WHERE id=$1 AND status<>'DISCONNECTED'`, [now.id]);
      await recordCheck("github", false, { message: error.kind === "missing" ? "GitHub access was removed. Install the app again, then connect." : error.message });
      if (error.kind === "missing") return githubState();
    }
    throw error;
  }
}

export const recordCheck = (provider: "github" | "cloudflare", ok: boolean, details: object) =>
  pool.query(`INSERT INTO hosting_check(provider,ok,details) VALUES($1,$2,$3::jsonb) ON CONFLICT (provider) DO UPDATE SET ok=EXCLUDED.ok, details=EXCLUDED.details, checked_at=now()`, [provider, ok, JSON.stringify(details)]);

/** The connected account and its repositories, for Settings. Nothing secret: no tokens, keys or installation ids. */
export async function githubState() {
  const account = await current();
  if (!account) return { account: null, repositories: [] };
  const { rows } = await pool.query<{ id: string; owner: string; name: string; private: boolean; archived: boolean; available: boolean; demo_allowed: boolean; demos: number }>(
    `SELECT r.id,r.owner,r.name,r.private,r.archived,r.available,r.demo_allowed,(SELECT count(*)::int FROM demo_hosting h WHERE h.repository_id=r.id AND h.state<>'DELETED') AS demos
     FROM github_repository r WHERE r.installation_id=$1 AND (r.available OR EXISTS (SELECT 1 FROM demo_hosting h WHERE h.repository_id=r.id AND h.state<>'DELETED')) ORDER BY lower(r.name) LIMIT 2000`, [account.id]);
  return {
    account: { login: account.account_login, status: account.status, allRepositories: account.repository_selection === "all", syncedAt: account.synced_at?.toISOString() ?? null },
    repositories: rows.map((r) => ({ id: r.id, name: `${r.owner}/${r.name}`, private: r.private, archived: r.archived, available: r.available, allowed: r.demo_allowed, demos: r.demos })),
  };
}

export async function allowRepository(id: unknown, allowed: boolean) {
  if (!ID.test(String(id))) throw new DemoError("Repository not found.", 404);
  const done = await pool.query(`UPDATE github_repository SET demo_allowed=$2, updated_at=now() WHERE id=$1 AND (available OR NOT $2)`, [id, allowed]);
  if (!done.rowCount) throw new DemoError("Repository not found.", 404);
  await wakeAll(pool, "repository_id=$1", [id]); // turns its automatic updates on or off
}

/** What the New demo form may offer. */
export async function approvedRepositories(search = "") {
  const { rows } = await pool.query<{ id: string; owner: string; name: string; private: boolean; default_branch: string }>(
    `SELECT r.id,r.owner,r.name,r.private,r.default_branch FROM github_repository r JOIN github_installation i ON i.id=r.installation_id AND i.status='CONNECTED'
     WHERE r.available AND r.demo_allowed AND NOT r.archived AND ($1='' OR position(lower($1) in lower(r.owner||'/'||r.name))>0) ORDER BY lower(r.name) LIMIT 50`, [search.trim().slice(0, 100)]);
  return rows.map((r) => ({ id: r.id, owner: r.owner, name: r.name, private: r.private, defaultBranch: r.default_branch }));
}

const REPO = `SELECT r.*,i.status AS installation_status FROM github_repository r JOIN github_installation i ON i.id=r.installation_id WHERE r.id=$1`;
const repositoryRow = async (id: string) => (await pool.query<RepositoryRow>(REPO, [id])).rows[0];

/** An approved repository, read live from GitHub by id, so a rename or transfer is noticed. Others answer 404: their names aren't given away. */
async function usableRepository(id: unknown) {
  requireGithub();
  const row = ID.test(String(id)) ? await repositoryRow(String(id)) : undefined;
  if (!row || !row.demo_allowed || !row.available) throw new DemoError("Repository not found, or not approved for demos.", 404);
  const problem = repositoryProblem(row);
  if (problem) throw new DemoError(problem, 409);
  const ref = { installationId: row.installation_id, owner: row.owner, name: row.name };
  const live = await getRepository(ref).catch((e) => { if (e instanceof ProviderError && e.kind === "missing") return null; throw e; });
  if (live && String(live.id) === row.id) {
    await saveRepositories(row.installation_id, [live]);
  } else {
    await syncRepositories(); // renamed, moved or gone: look it up by its id
  }
  const fresh = await repositoryRow(row.id);
  const now = fresh && repositoryProblem(fresh);
  if (!fresh || now) throw new DemoError(now ?? "Repository not found.", 409);
  return { row: fresh, ref: { installationId: fresh.installation_id, owner: fresh.owner, name: fresh.name } };
}

export type Inspection = { repository: { id: string; owner: string; name: string; defaultBranch: string }; branch: string; branchNote: string | null; branches: string[]; commit: Commit; rootDir: string; detection: Detection };

/** Everything step 2 and 3 of the form show. Always worked out on the server, and again when the demo is created. */
export async function inspectRepository(id: unknown, askedBranch?: unknown, askedFolder?: unknown): Promise<Inspection> {
  const rootDir = cleanFolder(askedFolder);
  if (rootDir === null) throw new DemoError("The folder must be a path inside the repository, e.g. apps/web.", 400);
  if (askedBranch != null && askedBranch !== "" && (typeof askedBranch !== "string" || askedBranch.length > 250)) throw new DemoError("Choose a branch.", 400);
  try {
    const { row, ref } = await usableRepository(id);
    const branches = await listBranches(ref);
    const branch = (askedBranch as string) || (branches.includes("main") ? "main" : row.default_branch);
    const commit = await branchHead(ref, branch);
    if (!commit) throw new DemoError(branches.length ? `The branch "${branch}" is not in this repository.` : "This repository is empty.", 409);
    const tree = await listFiles(ref, commit.sha);
    const detection = await detect({ ...tree, read: (path) => readFile(ref, path, commit.sha) }, rootDir);
    if (detection.kind === "WORKER" && !hostingFlags().workers) Object.assign(detection, { kind: null, reason: `This ${detection.framework} app needs a server, and server hosting is not set up in Settings yet. You can still add the demo with its own link.` });
    return { repository: { id: row.id, owner: row.owner, name: row.name, defaultBranch: row.default_branch }, branch, branches,
      branchNote: !askedBranch && branch !== "main" ? `There is no main branch, so ${branch} (the default) is used.` : null, commit, rootDir, detection };
  } catch (error) { return asDemoError(error); }
}

type Payload = { ref?: string; after?: string; deleted?: boolean; action?: string; installation?: { id?: number }; repository?: Repository & { pushed_at?: number | string }; repositories_removed?: { id: number }[] };
/**
 * Handles one verified webhook delivery. Recording the delivery and acting on it are one transaction, so a repeat does
 * nothing and a failed attempt can be sent again. It never starts a build: Cloudflare does that, we only look sooner.
 */
export async function handleDelivery(deliveryId: string, event: string, p: Payload): Promise<"handled" | "repeat"> {
  let resync = false;
  const result = await transaction(async (db) => {
    if (!(await db.query(`INSERT INTO github_delivery(delivery_id,event) VALUES($1,$2) ON CONFLICT DO NOTHING`, [deliveryId, event])).rowCount) return "repeat" as const;
    await db.query(`DELETE FROM github_delivery WHERE received_at < now() - interval '30 days'`);
    const installation = Number(p.installation?.id) || 0, repo = Number(p.repository?.id) || 0;
    if (event === "push" && repo && p.ref?.startsWith("refs/heads/") && !p.deleted && /^[0-9a-f]{40,64}$/.test(p.after ?? "")) {
      const raw = p.repository?.pushed_at;
      const pushed = typeof raw === "number" ? new Date(raw * 1000) : raw ? new Date(raw) : new Date();
      // deliveries can arrive in any order: only a newer push replaces what we know
      await db.query(`UPDATE demo_hosting h SET pushed_commit=$3, pushed_at=$4, wake=wake+1, due_at=now() FROM demo d
        WHERE d.id=h.demo_id AND d.archived_at IS NULL AND h.repository_id=$1 AND h.branch=$2 AND h.state='ACTIVE' AND (h.pushed_at IS NULL OR h.pushed_at <= $4)`, [repo, p.ref.slice("refs/heads/".length), p.after, pushed]);
    } else if (event === "repository" && repo && p.repository?.owner) {
      const r = p.repository;
      await db.query(`UPDATE github_repository SET owner_id=$2, owner=$3, name=$4, private=$5, default_branch=$6, archived=$7, available=available AND $8<>'deleted', updated_at=now() WHERE id=$1`,
        [repo, r.owner.id, r.owner.login, r.name, r.private, r.default_branch, r.archived, p.action ?? ""]);
      await wakeAll(db, `repository_id=$1`, [repo]); // the new name has to reach Cloudflare
    } else if (event === "installation" && installation) {
      const status = p.action === "deleted" ? "REVOKED" : p.action === "suspend" ? "SUSPENDED" : p.action === "unsuspend" ? "CONNECTED" : null;
      if (status) { await db.query(`UPDATE github_installation SET status=$2 WHERE id=$1 AND status<>'DISCONNECTED'`, [installation, status]); forgetToken(String(installation)); }
    } else if (event === "installation_repositories" && installation) {
      const removed = (p.repositories_removed ?? []).map((r) => String(Number(r.id)));
      if (removed.length) await db.query(`UPDATE github_repository SET available=false, updated_at=now() WHERE installation_id=$1 AND id IN (SELECT value::bigint FROM jsonb_array_elements_text($2::jsonb))`, [installation, JSON.stringify(removed)]);
      resync = p.action === "added" && Boolean((await db.query(`SELECT 1 FROM github_installation WHERE id=$1 AND status='CONNECTED'`, [installation])).rowCount);
    }
    return "handled" as const;
  });
  // best effort: "Refresh" in Settings does the same
  if (resync) await syncRepositories().catch(() => console.warn("[hosting] repository refresh after a webhook failed"));
  return result;
}
