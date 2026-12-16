import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { ProjectError, transaction } from "@/lib/projects";
import { revokeContactAccess } from "@/lib/client-portal";

/**
 * Client contacts on a project (people at the client: name, email, phone, job title). They live in
 * project_contact as ADDRESS rows, the same rows Project Intelligence uses to match mail to the project, and
 * every project member's Gmail import treats these emails as approved (lib/intelligence/sync.ts) for as long
 * as they are on the project. A project can have any number of contacts.
 */
export type ClientContact = { id: string; name: string; email: string; phone: string; title: string; company: string; created_at: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID = /^[1-9]\d{0,18}$/;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function fields(input: Record<string, unknown>) {
  const name = text(input.name, 160);
  const email = text(input.email, 320).toLowerCase();
  if (!name) throw new ProjectError("Contact name is required.");
  if (!EMAIL.test(email)) throw new ProjectError("Enter a valid email address.");
  return { name, email, phone: text(input.phone, 40), title: text(input.title, 120), company: text(input.company, 160) };
}

export async function listContacts(projectId: string): Promise<ClientContact[]> {
  const { rows } = await pool.query(
    `SELECT id, name, value AS email, phone, title, company, created_at FROM project_contact WHERE project_id=$1 AND kind='ADDRESS' ORDER BY created_at, id`, [projectId]);
  return rows.map((r) => ({ id: String(r.id), name: r.name, email: r.email, phone: r.phone, title: r.title, company: r.company, created_at: new Date(r.created_at).toISOString() }));
}

const duplicate = (e: unknown) => (e as { code?: string })?.code === "23505";

export const addContact = (projectId: string, actorId: string, input: Record<string, unknown>) => transaction((client) => addContactIn(client, projectId, actorId, input));

/** The same, inside the caller's transaction (a demo being converted). */
export async function addContactIn(client: PoolClient, projectId: string, actorId: string, input: Record<string, unknown>) {
  const c = fields(input);
  try {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO project_contact(project_id,kind,value,name,phone,title,company,created_by)
       SELECT id,'ADDRESS',$2,$3,$4,$5,$6,$7 FROM project WHERE id=$1 AND archived=false RETURNING id`,
      [projectId, c.email, c.name, c.phone, c.title, c.company, actorId]);
    if (!rows[0]) throw new ProjectError("Project not found.", 404);
    await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'contact.added',$3)`, [projectId, actorId, JSON.stringify({ name: c.name })]);
    return String(rows[0].id);
  } catch (e) {
    if (duplicate(e)) throw new ProjectError("That email is already a contact on this project.", 409);
    throw e;
  }
}

export async function updateContact(projectId: string, contactId: string, actorId: string, input: Record<string, unknown>) {
  if (!ID.test(contactId)) throw new ProjectError("Contact not found.", 404);
  const c = fields(input);
  // a different email is a different person: portal access given through this contact does not carry over to them
  const before = (await pool.query<{ value: string }>(`SELECT value FROM project_contact WHERE id=$1 AND project_id=$2 AND kind='ADDRESS'`, [contactId, projectId])).rows[0];
  try {
    const r = await pool.query(`UPDATE project_contact SET value=$3,name=$4,phone=$5,title=$6,company=$7 WHERE id=$1 AND project_id=$2 AND kind='ADDRESS'`,
      [contactId, projectId, c.email, c.name, c.phone, c.title, c.company]);
    if (!r.rowCount) throw new ProjectError("Contact not found.", 404);
  } catch (e) {
    if (duplicate(e)) throw new ProjectError("That email is already a contact on this project.", 409);
    throw e;
  }
  if (before && before.value.toLowerCase() !== c.email) await revokeContactAccess(projectId, contactId, actorId);
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'contact.updated',$3)`, [projectId, actorId, JSON.stringify({ name: c.name })]);
}

export async function deleteContact(projectId: string, contactId: string, actorId: string) {
  if (!ID.test(contactId)) throw new ProjectError("Contact not found.", 404);
  await revokeContactAccess(projectId, contactId, actorId); // removing the contact ends the portal access it gave
  const r = await pool.query<{ name: string }>(`DELETE FROM project_contact WHERE id=$1 AND project_id=$2 AND kind='ADDRESS' RETURNING name`, [contactId, projectId]);
  if (!r.rows[0]) throw new ProjectError("Contact not found.", 404);
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'contact.removed',$3)`, [projectId, actorId, JSON.stringify({ name: r.rows[0].name })]);
}
