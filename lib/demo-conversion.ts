import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { ownsDemo } from "@/lib/demo-access";
import { DemoError, withoutLogin } from "@/lib/demos";
import { addDemoLinks } from "@/lib/project-demos";
import { addContactIn } from "@/lib/contacts";
import type { AppUser } from "@/lib/permissions";
import { isAdminRole, MANAGER_ROLES } from "@/lib/roles";
import { insertProject, parseNewProject, ProjectError, transaction } from "@/lib/projects";

/**
 * A won demo becomes a project, once. Everything happens in one transaction that holds the demo's row lock, so a
 * double click, a retry or two people at the same moment all end with the same project (the unique demo_id in
 * project_conversion backs this up). The demo stays as it was, its guests get nothing on the project, and what the
 * client accepted is copied, so later edits to the demo don't change the record.
 */

export type ConversionResult = { projectId: number; created: boolean };
/** The deployed version behind the demo's link; state is null for a plain link. */
type Deployed = { state: string | null; deployment: string | null; commit_sha: string | null; deployment_url: string | null; repository_id: string | null; repository: string | null };
type DemoRow = Deployed & { id: string; title: string; url: string; description: string | null; image_key: string | null; owner_id: string | null };

const text = (value: unknown) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");

/** Folders a person may pick: all of them for admins, otherwise those holding a project they are on. A folder's name can be a client's name. */
const FOLDER_VISIBLE = `($1::boolean OR EXISTS (SELECT 1 FROM project p JOIN project_member m ON m.project_id=p.id AND m.user_id=$2 WHERE p.folder_id=f.id AND p.archived=false))`;

/** An existing folder with this name, or a new one. */
async function folderNamed(client: PoolClient, name: string, actor: string) {
  if (name.length > 80) throw new ProjectError("Folder name must be 80 characters or shorter.");
  await client.query(`INSERT INTO project_folder(name,created_by) VALUES($1,$2) ON CONFLICT DO NOTHING`, [name, actor]);
  return (await client.query<{ id: string }>(`SELECT id FROM project_folder WHERE lower(name)=lower($1)`, [name])).rows[0].id;
}

/** A free project code from the title. Salespeople never see codes, so a clash must not stop them. */
async function freeSlug(client: PoolClient, title: string, demoId: string) {
  const base = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  if (!base) return `project-d${demoId}`; // an Arabic title has no Latin letters to build a code from
  const taken = (await client.query(`SELECT 1 FROM project WHERE slug=$1`, [base])).rowCount;
  return taken ? `${base}-d${demoId}` : base;
}

export async function convertDemo(demoId: string, input: Record<string, unknown>, user: AppUser): Promise<ConversionResult> {
  if (!/^[1-9]\d{0,17}$/.test(demoId)) throw new DemoError("Demo not found.", 404);
  try {
    return await transaction(async (client) => {
      const demo = (await client.query<DemoRow>(`SELECT d.id,d.title,d.url,d.description,d.image_key,d.owner_id,h.state,x.provider_id AS deployment,x.commit_sha,x.url AS deployment_url,h.repository_id,r.owner||'/'||r.name AS repository
        FROM demo d LEFT JOIN demo_hosting h ON h.demo_id=d.id LEFT JOIN github_repository r ON r.id=h.repository_id LEFT JOIN demo_deployment x ON x.id=h.live_deployment_id WHERE d.id=$1 FOR UPDATE OF d`, [demoId])).rows[0];
      if (!demo || !ownsDemo(user, demo.owner_id)) throw new DemoError("Demo not found.", 404);
      const before = (await client.query<{ project_id: string }>(`SELECT project_id FROM project_conversion WHERE demo_id=$1`, [demoId])).rows[0];
      if (before) return { projectId: Number(before.project_id), created: false };
      // what was accepted has to be a version that exists
      if (demo.state && (!demo.deployment || demo.state === "DELETING" || demo.state === "DELETED")) throw new DemoError("This demo has no working version to accept. Deploy it first.", 409);

      // only these fields are taken from the form: status, production link and the like are not the salesperson's to set
      const project = parseNewProject({
        title: input.title, clientName: input.clientName, description: input.description ?? demo.description, startDate: input.startDate, dueDate: input.dueDate,
        memberIds: input.memberIds, managerId: input.managerId, folderId: input.folderId, stagingUrl: demo.state ? null : withoutLogin(demo.url), // a deployed demo keeps following its branch, so it is not the project's staging site
        slug: await freeSlug(client, text(input.title), demoId),
      });
      const newFolder = text(input.newFolderName);
      if (newFolder) project.folder = await folderNamed(client, newFolder, user.id);
      else if (project.folder && !(await client.query(`SELECT 1 FROM project_folder f WHERE ${FOLDER_VISIBLE} AND f.id=$3`, [isAdminRole(user.role), user.id, project.folder])).rowCount) throw new ProjectError("Folder not found.", 404);

      const id = await insertProject(client, project, user.id);
      await client.query(`INSERT INTO project_conversion(project_id,demo_id,accepted_title,accepted_url,accepted_description,accepted_image_key,converted_by,accepted_commit,accepted_deployment_id,accepted_deployment_url,accepted_repository_id,accepted_repository) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [id, demoId, demo.title, withoutLogin(demo.url), demo.description, demo.image_key, user.id, demo.commit_sha, demo.deployment, demo.deployment_url, demo.repository_id, demo.repository]);
      await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'demo.converted',$3)`, [id, user.id, JSON.stringify({ demoId: Number(demoId), title: demo.title })]);
      await addDemoLinks(client, id, [{ kind: "demo", id: Number(demoId) }], user.id);
      if (text(input.contactName) || text(input.contactEmail)) await addContactIn(client, id, user.id, { name: input.contactName, email: input.contactEmail, company: project.clientName });
      return { projectId: Number(id), created: true };
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new ProjectError("Another project was created at the same moment. Try again.", 409);
    throw error;
  }
}

/**
 * What the conversion form needs: choices, and the demo's guests as likely contacts. Client names come only from
 * projects the person can already see; staff are names and roles, without email addresses.
 */
export async function conversionOptions(demoId: string, user: AppUser) {
  const admin = isAdminRole(user.role);
  const [demo, guests, folders, staff, clients, linked] = await Promise.all([
    pool.query<{ title: string; url: string; description: string | null; project_id: string | null }>(`SELECT d.title,d.url,d.description,c.project_id FROM demo d LEFT JOIN project_conversion c ON c.demo_id=d.id WHERE d.id=$1`, [demoId]),
    // its own guests first; those of its folder only for admins, who manage them
    pool.query<{ name: string; email: string }>(`SELECT name,email FROM (
        SELECT 1 AS src,created_at,id,name,email FROM demo_guest WHERE demo_id=$1
        UNION ALL SELECT 2,g.created_at,g.id,g.name,g.email FROM demo_folder_guest g JOIN demo d ON d.folder_id=g.folder_id WHERE d.id=$1 AND $2::boolean AND NOT EXISTS (SELECT 1 FROM demo_guest o WHERE o.demo_id=$1 AND lower(o.email)=lower(g.email))
      ) x ORDER BY src,created_at,id`, [demoId, admin]),
    pool.query<{ id: string; name: string }>(`SELECT f.id,f.name FROM project_folder f WHERE ${FOLDER_VISIBLE} ORDER BY lower(f.name),f.id`, [admin, user.id]),
    pool.query<{ id: string; name: string; role: string }>(`SELECT u.id,u.name,r.role FROM "user" u JOIN app_user_role r ON r.user_id=u.id WHERE r.disabled_at IS NULL ORDER BY u.name,u.id`),
    pool.query<{ client_name: string }>(`SELECT DISTINCT p.client_name FROM project p WHERE p.archived=false AND ($1::boolean OR EXISTS (SELECT 1 FROM project_member m WHERE m.project_id=p.id AND m.user_id=$2)) ORDER BY 1 LIMIT 500`, [admin, user.id]),
    // projects that already show this demo: a hint that the work may have been started by hand
    pool.query<{ title: string }>(`SELECT DISTINCT p.title FROM project_demo_link l JOIN project p ON p.id=l.project_id AND p.archived=false JOIN demo d ON d.id=$1
      WHERE l.demo_id=d.id AND ($2::boolean OR EXISTS (SELECT 1 FROM project_member m WHERE m.project_id=p.id AND m.user_id=$3)) ORDER BY 1`, [demoId, admin, user.id]),
  ]);
  if (!demo.rows[0]) throw new DemoError("Demo not found.", 404);
  const { project_id, ...details } = demo.rows[0];
  return {
    demo: details, projectId: project_id == null ? null : Number(project_id), guests: guests.rows,
    folders: folders.rows.map((f) => ({ id: Number(f.id), name: f.name })),
    staff: staff.rows.map((s) => ({ ...s, canManage: MANAGER_ROLES.includes(s.role) })),
    clients: clients.rows.map((c) => c.client_name), linkedProjects: linked.rows.map((p) => p.title),
  };
}
export type ConversionOptions = Awaited<ReturnType<typeof conversionOptions>>;
