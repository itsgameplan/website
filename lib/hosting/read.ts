import { pool } from "@/lib/db";
import { hostingFlags } from "@/lib/hosting/config";
import { repositoryProblem, type RepositoryRow } from "@/lib/hosting/repository-problem";
import type { DeploymentView, HostingView } from "@/lib/hosting/view";

/** Reads of deployed demos for the pages. Kept apart from the write services, and never calls GitHub or Cloudflare. */
type Row = Record<string, unknown>;
const iso = (d: unknown) => (d ? new Date(d as string | Date).toISOString() : null);
const COLUMNS = `x.id,x.status,x.trigger,x.branch,x.commit_sha,x.commit_message,x.failure,x.created_at,x.finished_at,u.name AS by_name`;
const FROM = `FROM demo_deployment x LEFT JOIN "user" u ON u.id=x.initiated_by`;
const NEWEST = `ORDER BY COALESCE(x.provider_created_at,x.created_at) DESC,x.id DESC`;

const deployment = (r: Row, liveId: unknown): DeploymentView => ({
  id: Number(r.id), status: r.status as DeploymentView["status"], trigger: r.trigger as DeploymentView["trigger"], branch: String(r.branch),
  commit: (r.commit_sha as string | null) ?? null, message: String(r.commit_message ?? ""), failure: (r.failure as string | null) ?? null, by: (r.by_name as string | null) ?? null,
  live: String(r.id) === String(liveId), createdAt: iso(r.created_at)!, finishedAt: iso(r.finished_at),
});

/** Hosting of the given demos, in one query, by demo id. */
export async function hostingOf(demoIds: (string | number | bigint)[]): Promise<Map<number, HostingView>> {
  if (!demoIds.length) return new Map();
  const { rows } = await pool.query<Row & RepositoryRow>(
    `SELECT h.demo_id,h.state,h.visibility,h.kind,h.branch,h.framework,h.root_dir,h.build_command,h.output_dir,h.problem,h.live_deployment_id,
       -- open to strangers: found so from outside, or meant to be closed while no rule is confirmed at Cloudflare yet
       (h.exposed OR (h.live_deployment_id IS NOT NULL AND h.applied_access IS NULL AND h.state NOT IN ('DELETING','DELETED') AND (h.visibility='PRIVATE' OR h.state='UNPUBLISHED' OR d.archived_at IS NOT NULL))) AS exposed,
       r.owner,r.name,r.available,r.archived,r.demo_allowed,i.status AS installation_status, to_jsonb(latest) AS latest, to_jsonb(live) AS live,
       (h.due_at < now() - interval '2 minutes' AND (h.locked_at IS NULL OR h.locked_at < now() - interval '5 minutes')) AS stalled
     FROM demo_hosting h JOIN demo d ON d.id=h.demo_id JOIN github_repository r ON r.id=h.repository_id JOIN github_installation i ON i.id=r.installation_id
     LEFT JOIN LATERAL (SELECT ${COLUMNS} ${FROM} WHERE x.demo_id=h.demo_id AND x.status<>'CANCELLED' ${NEWEST} LIMIT 1) latest ON true
     LEFT JOIN LATERAL (SELECT ${COLUMNS} ${FROM} WHERE x.id=h.live_deployment_id) live ON true
     WHERE h.demo_id IN (SELECT value::bigint FROM jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(demoIds.map(String))]);
  const part = (value: unknown, liveId: unknown) => {
    const d = (typeof value === "string" ? JSON.parse(value) : value) as Row | null;
    return d?.id == null ? null : deployment(d, liveId);
  };
  return new Map(rows.map((r) => [Number(r.demo_id), {
    state: r.state as HostingView["state"], visibility: r.visibility as HostingView["visibility"], kind: r.kind as HostingView["kind"], exposed: Boolean(r.exposed),
    repository: `${r.owner}/${r.name}`, repositoryUrl: `https://github.com/${r.owner}/${r.name}`, repositoryProblem: repositoryProblem(r),
    branch: String(r.branch), framework: String(r.framework), rootDir: String(r.root_dir), buildCommand: String(r.build_command), outputDir: String(r.output_dir),
    latest: part(r.latest, r.live_deployment_id), live: part(r.live, r.live_deployment_id), problem: (r.problem as string | null) ?? null, stalled: Boolean(r.stalled),
  }]));
}

/** The last 50 attempts of one demo. */
export async function deploymentHistory(demoId: string) {
  const { rows } = await pool.query<Row>(`SELECT ${COLUMNS},h.live_deployment_id ${FROM} JOIN demo_hosting h ON h.demo_id=x.demo_id WHERE x.demo_id=$1 ${NEWEST} LIMIT 50`, [demoId]);
  return rows.map((r) => deployment(r, r.live_deployment_id));
}

/** Deployed demos that nobody should open now: archived, taken offline, or not online yet. SQL on `d` = demo. */
export const HOSTING_CLOSED = `EXISTS (SELECT 1 FROM demo_hosting h WHERE h.demo_id=d.id AND (d.archived_at IS NOT NULL OR h.state NOT IN ('ACTIVE','DISCONNECTED') OR h.live_deployment_id IS NULL))`;

/** Whether the New demo form can offer GitHub, and why not. */
export async function hostingOptions() {
  const flags = hostingFlags();
  const { rows } = await pool.query<{ connected: boolean; repositories: number; cloudflare: boolean | null; private: boolean | null }>(
    `SELECT EXISTS (SELECT 1 FROM github_installation WHERE status='CONNECTED') AS connected,
       (SELECT count(*)::int FROM github_repository r JOIN github_installation i ON i.id=r.installation_id AND i.status='CONNECTED' WHERE r.available AND r.demo_allowed AND NOT r.archived) AS repositories,
       (SELECT ok FROM hosting_check WHERE provider='cloudflare') AS cloudflare, (SELECT (details->>'access')::boolean AND (details->>'pin')::boolean FROM hosting_check WHERE provider='cloudflare') AS private`);
  const s = rows[0];
  const reason = !flags.enabled ? "Deploying from GitHub is not turned on." : !flags.github || !s.connected ? "GitHub is not connected yet." : !flags.cloudflare || !s.cloudflare ? "Cloudflare is not ready yet." : !s.repositories ? "No repository is approved for demos yet." : null;
  return { enabled: flags.enabled, ready: reason === null, reason, privateReady: Boolean(s.private) };
}
export type HostingOptions = Awaited<ReturnType<typeof hostingOptions>>;

/** The status of some demos, for a page that is waiting for a build. `owner` limits it to that person's demos. */
export async function statusOf(ids: string[], owner: string | null) {
  const { rows } = await pool.query<{ id: string; url: string }>(`SELECT id,url FROM demo WHERE id IN (SELECT value::bigint FROM jsonb_array_elements_text($1::jsonb)) AND ($2::text IS NULL OR owner_id=$2)`, [JSON.stringify(ids), owner]);
  const hosting = await hostingOf(rows.map((r) => r.id));
  return rows.flatMap((r) => { const h = hosting.get(Number(r.id)); return h ? [{ id: Number(r.id), url: r.url, hosting: h }] : []; });
}
