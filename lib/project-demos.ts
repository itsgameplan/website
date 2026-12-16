import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { DemoError, demoImageUrl, withoutLogin } from "@/lib/demos";
import { folderHue } from "@/lib/folder-color";
import { HOSTING_CLOSED } from "@/lib/hosting/read";

/**
 * Demos linked to a project: single demos and/or whole demo folders. A linked folder is live, so a demo filed in it
 * later shows on the project too. Only admins can link (they are the ones who see the Demos page); everyone with
 * access to the project sees the linked demos, without their guests. An admin who links a demo chooses to share its link as it is; a converted demo is linked by itself,
 * so a login inside its link is left out.
 */
export type DemoTarget = { kind: "demo" | "folder"; id: number };
export type DemoLink = DemoTarget & { name: string; count: number; hue: number | null };
export type ProjectDemo = { id: number; title: string; url: string; description: string | null; imageUrl: string | null; folder: string | null };

const MAX_LINKS = 50;
const COLUMN = { demo: "demo_id", folder: "folder_id" } as const;

/** [{kind, id}] as sent by the browser, checked and without repeats. */
export function parseTargets(value: unknown): DemoTarget[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_LINKS) throw new DemoError("Invalid demo links.", 400);
  const seen = new Map<string, DemoTarget>();
  for (const v of value as ({ kind?: unknown; id?: unknown } | null)[]) {
    const id = Number(v?.id), kind = v?.kind;
    if ((kind !== "demo" && kind !== "folder") || !Number.isSafeInteger(id) || id < 1) throw new DemoError("Invalid demo links.", 400);
    seen.set(`${kind}:${id}`, { kind, id });
  }
  return [...seen.values()];
}

/** Adds links inside the caller's transaction (also used while a project is being created). */
export async function addDemoLinks(client: PoolClient, projectId: string, targets: DemoTarget[], actor: string) {
  for (const t of targets) {
    const found = await client.query<{ name: string }>(t.kind === "demo" ? `SELECT title AS name FROM demo WHERE id=$1` : `SELECT name FROM demo_folder WHERE id=$1`, [t.id]);
    if (!found.rows[0]) throw new DemoError(t.kind === "demo" ? "Demo not found." : "Folder not found.", 404);
    const added = await client.query(`INSERT INTO project_demo_link(project_id,${COLUMN[t.kind]},created_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [projectId, t.id, actor]);
    if (added.rowCount) await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'project.demo_linked',$3)`, [projectId, actor, JSON.stringify({ ...t, name: found.rows[0].name })]);
  }
}

export async function linkDemos(projectId: string, value: unknown, actor: string) {
  const targets = parseTargets(value);
  if (!targets.length) throw new DemoError("Choose a demo or a demo folder.", 400);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await addDemoLinks(client, projectId, targets, actor);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

/** Removes the link only; the demo and its folder stay as they are. */
export async function unlinkDemo(projectId: string, value: unknown, actor: string) {
  const [t] = parseTargets([value]);
  const removed = await pool.query(`DELETE FROM project_demo_link WHERE project_id=$1 AND ${COLUMN[t.kind]}=$2`, [projectId, t.id]);
  if (!removed.rowCount) throw new DemoError("That demo is not linked to this project.", 404);
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'project.demo_unlinked',$3)`, [projectId, actor, JSON.stringify(t)]);
}

export async function countDemoLinks(projectId: string) {
  const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM project_demo_link WHERE project_id=$1`, [projectId]);
  return rows[0].n;
}

/** The project's links, and the demos they add up to (each once, however many ways it is linked). */
export async function projectDemos(projectId: string): Promise<{ links: DemoLink[]; demos: ProjectDemo[] }> {
  const [links, demos] = await Promise.all([
    pool.query<{ demo_id: string | null; folder_id: string | null; name: string; hue: number | null; n: number }>(
      `SELECT l.demo_id, l.folder_id, COALESCE(d.title, f.name) AS name, f.hue,
         (CASE WHEN l.folder_id IS NULL THEN 1 ELSE (SELECT count(*) FROM demo x WHERE x.folder_id=l.folder_id) END)::int AS n
       FROM project_demo_link l LEFT JOIN demo d ON d.id=l.demo_id LEFT JOIN demo_folder f ON f.id=l.folder_id
       WHERE l.project_id=$1 ORDER BY (l.folder_id IS NULL), lower(COALESCE(d.title, f.name)), l.id`, [projectId]),
    pool.query<{ id: string; title: string; url: string; description: string | null; image_key: string | null; folder: string | null; converted: boolean }>(
      `SELECT d.id, d.title, CASE WHEN ${HOSTING_CLOSED} THEN '' ELSE d.url END AS url, d.description, d.image_key, f.name AS folder, EXISTS (SELECT 1 FROM project_conversion c WHERE c.project_id=$1 AND c.demo_id=d.id) AS converted FROM demo d LEFT JOIN demo_folder f ON f.id=d.folder_id
       WHERE EXISTS (SELECT 1 FROM project_demo_link l WHERE l.project_id=$1 AND (l.demo_id=d.id OR l.folder_id=d.folder_id))
       ORDER BY d.created_at DESC, d.id DESC`, [projectId]),
  ]);
  return {
    links: links.rows.map((l) => ({ kind: l.folder_id ? ("folder" as const) : ("demo" as const), id: Number(l.folder_id ?? l.demo_id), name: l.name, count: l.n, hue: l.folder_id ? folderHue(Number(l.folder_id), l.hue) : null })),
    demos: await Promise.all(demos.rows.map(async (d) => ({ id: Number(d.id), title: d.title, url: d.converted ? withoutLogin(d.url) : d.url, description: d.description, imageUrl: await demoImageUrl(d.image_key), folder: d.folder }))),
  };
}
