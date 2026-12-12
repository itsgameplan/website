import { randomUUID } from "node:crypto";
import { pool } from "@/lib/db";
import { assets, storageConfigured } from "@/lib/storage";

export class CollaborationError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const allowed: Record<string, string[]> = {
  pdf: ["application/pdf"], doc: ["application/msword"], docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xls: ["application/vnd.ms-excel"], xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ppt: ["application/vnd.ms-powerpoint"], pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  txt: ["text/plain"], png: ["image/png"], jpg: ["image/jpeg"], jpeg: ["image/jpeg"], webp: ["image/webp"],
};
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

export async function projectMembers(projectId: string) {
  const { rows } = await pool.query<{ id: string; name: string; email: string }>(
    `SELECT u.id,u.name,u.email FROM project_member m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 ORDER BY u.name`, [projectId]);
  return rows;
}

export async function listComments(projectId: string) {
  const { rows } = await pool.query(`SELECT c.id,c.project_id,c.parent_id,CASE WHEN c.deleted_at IS NULL THEN c.body ELSE NULL END AS body,c.edited_at,c.deleted_at,c.created_at,
    u.id AS author_id,COALESCE(u.name,ca.name) AS author_name,(c.client_author_id IS NOT NULL) AS from_client,
    COALESCE((SELECT json_agg(cm.user_id) FROM project_comment_mention cm WHERE cm.comment_id=c.id),'[]'::json) AS mentions,
    COALESCE((SELECT json_agg(json_build_object('id',d.id,'name',d.original_name)) FROM comment_attachment a JOIN project_document d ON d.id=a.document_id WHERE a.comment_id=c.id AND d.deleted_at IS NULL),'[]'::json) AS attachments
    FROM project_comment c LEFT JOIN "user" u ON u.id=c.author_id LEFT JOIN client_account ca ON ca.id=c.client_author_id WHERE c.project_id=$1 ORDER BY c.created_at ASC LIMIT 500`, [projectId]);
  return rows;
}

export async function addComment(projectId: string, authorId: string, body: string, mentionIds: string[], parentId?: string, documentIds: string[] = []) {
  if (!body.trim() || body.length > 5000) throw new CollaborationError("Comment must be 1–5000 characters.");
  if (mentionIds.length > 50 || mentionIds.some((id) => typeof id !== "string" || id.length > 255) || documentIds.length > 20 || documentIds.some((id) => !/^[1-9]\d*$/.test(String(id))) || (parentId && !/^[1-9]\d*$/.test(parentId))) throw new CollaborationError("Invalid mentions or attachments.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (parentId) {
      const parent = await client.query(`SELECT 1 FROM project_comment WHERE id=$1 AND project_id=$2`, [parentId, projectId]);
      if (!parent.rowCount) throw new CollaborationError("Reply target not found.", 404);
    }
    const members = await client.query<{ user_id: string }>(`SELECT user_id FROM project_member WHERE project_id=$1 AND user_id=ANY($2::text[])`, [projectId, mentionIds]);
    if (members.rowCount !== new Set(mentionIds).size) throw new CollaborationError("Mentions must name project members.");
    const docs = await client.query(`SELECT id FROM project_document WHERE project_id=$1 AND id=ANY($2::bigint[]) AND deleted_at IS NULL`, [projectId, documentIds]);
    if (docs.rowCount !== new Set(documentIds).size) throw new CollaborationError("Attachment not found.");
    const { rows } = await client.query<{ id: string }>(`INSERT INTO project_comment(project_id,author_id,parent_id,body) VALUES($1,$2,$3,$4) RETURNING id`, [projectId, authorId, parentId || null, body.trim()]);
    const id = rows[0].id;
    for (const userId of new Set(mentionIds)) {
      await client.query(`INSERT INTO project_comment_mention(comment_id,user_id) VALUES($1,$2)`, [id, userId]);
      if (userId !== authorId) await client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href) VALUES($1,$2,'MENTION','You were mentioned in a project discussion',$3)`, [userId, projectId, `/admin/projects/${projectId}?tab=discussion#comment-${id}`]);
    }
    await client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href)
      SELECT pm.user_id,$1,'NEW_COMMENT','New project comment',$3 FROM project_member pm
      WHERE pm.project_id=$1 AND pm.user_id<>$2 AND NOT (pm.user_id=ANY($4::text[]))`,
      [projectId, authorId, `/admin/projects/${projectId}?tab=discussion#comment-${id}`, mentionIds]);
    for (const documentId of new Set(documentIds)) await client.query(`INSERT INTO comment_attachment(comment_id,document_id) VALUES($1,$2)`, [id, documentId]);
    await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'COMMENT_ADDED',$3::jsonb)`, [projectId, authorId, JSON.stringify({ commentId: id })]);
    await client.query("COMMIT");
    return id;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

export async function editComment(projectId: string, id: string, actorId: string, canModerate: boolean, body: string | null) {
  if (!/^[1-9]\d*$/.test(id)) throw new CollaborationError("Comment not found.", 404);
  if (body !== null && (!body.trim() || body.length > 5000)) throw new CollaborationError("Comment must be 1–5000 characters.");
  const { rowCount } = await pool.query(`UPDATE project_comment SET body=COALESCE($4,body), edited_at=CASE WHEN $4 IS NULL THEN edited_at ELSE now() END,
    deleted_at=CASE WHEN $4 IS NULL THEN now() ELSE deleted_at END
    WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL AND (author_id=$3 OR $5)`, [id, projectId, actorId, body?.trim() ?? null, canModerate]);
  if (!rowCount) throw new CollaborationError("Comment not found or editing not allowed.", 404);
}

export async function listDocuments(projectId: string) {
  const { rows } = await pool.query(`SELECT d.id,d.original_name,d.content_type,d.byte_size,d.description,d.created_at,d.uploaded_by,u.name AS uploaded_by_name,
    COALESCE((SELECT json_agg(json_build_object('userId',a.user_id,'name',au.name,'dueAt',a.due_at,'acknowledgedAt',a.acknowledged_at)) FROM document_assignment a JOIN "user" au ON au.id=a.user_id WHERE a.document_id=d.id),'[]'::json) AS assignments
    FROM project_document d LEFT JOIN "user" u ON u.id=d.uploaded_by WHERE d.project_id=$1 AND d.deleted_at IS NULL ORDER BY d.created_at DESC LIMIT 500`, [projectId]);
  return rows;
}

export async function uploadDocument(projectId: string, userId: string, file: File, description: string) {
  const name = file.name.replace(/[\\/\x00-\x1f]/g, "_").slice(0, 180);
  const ext = name.split(".").pop()?.toLowerCase() || "";
  if (!name || !allowed[ext]?.includes(file.type)) throw new CollaborationError("Unsupported document format.");
  if (file.size < 1 || file.size > MAX_DOCUMENT_BYTES) throw new CollaborationError("Document must be 20 MB or smaller.", 413);
  if (!storageConfigured()) throw new CollaborationError("Private object storage is unavailable.", 503);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext === "pdf" && new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new CollaborationError("Invalid PDF file.");
  if (["png", "jpg", "jpeg", "webp"].includes(ext)) {
    const valid = ext === "png" ? bytes[0] === 137 && bytes[1] === 80 : ext === "webp" ? new TextDecoder().decode(bytes.subarray(8, 12)) === "WEBP" : bytes[0] === 255 && bytes[1] === 216;
    if (!valid) throw new CollaborationError("Invalid image file.");
  }
  if (["docx", "xlsx", "pptx"].includes(ext) && !(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04)) throw new CollaborationError("Invalid Office document.");
  if (["doc", "xls", "ppt"].includes(ext) && !(bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0)) throw new CollaborationError("Invalid Office document.");
  if (ext === "txt") {
    try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw new CollaborationError("Text file must use UTF-8."); }
  }
  const key = `projects/${projectId}/documents/${randomUUID()}.${ext}`;
  await assets().upload(key, bytes, { contentType: file.type, cacheControl: "private, no-store" });
  const client = await pool.connect().catch(async (error) => { await assets().delete(key).catch(() => {}); throw error; });
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ id: string }>(`INSERT INTO project_document(project_id,uploaded_by,original_name,content_type,byte_size,object_key,description) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [projectId, userId, name, file.type, file.size, key, description.slice(0, 500) || null]);
    await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'DOCUMENT_UPLOADED',$3::jsonb)`, [projectId, userId, JSON.stringify({ documentId: rows[0].id, name })]);
    await client.query("COMMIT");
    return rows[0].id;
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); await assets().delete(key).catch(() => {}); throw error; }
  finally { client.release(); }
}

export async function documentUrl(projectId: string, documentId: string) {
  if (!/^[1-9]\d*$/.test(documentId)) throw new CollaborationError("Document not found.", 404);
  const { rows } = await pool.query<{ object_key: string; original_name: string }>(`SELECT object_key, original_name FROM project_document WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL`, [documentId, projectId]);
  if (!rows[0]) throw new CollaborationError("Document not found.", 404);
  // always a download (never rendered inline at the storage origin), under its original file name
  const ascii = rows[0].original_name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return assets().url(rows[0].object_key, { expiresIn: 60, responseContentDisposition: `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(rows[0].original_name)}` });
}

export async function assignDocument(projectId: string, documentId: string, assignedBy: string, userIds: string[], dueAt: string | null) {
  if (!userIds.length) throw new CollaborationError("Select at least one member.");
  if (!/^[1-9]\d*$/.test(documentId) || userIds.length > 100 || userIds.some((id) => typeof id !== "string" || !id || id.length > 255)) throw new CollaborationError("Invalid document assignment.");
  if (dueAt && Number.isNaN(Date.parse(dueAt))) throw new CollaborationError("Invalid due date.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const doc = await client.query(`SELECT 1 FROM project_document WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL`, [documentId, projectId]);
    if (!doc.rowCount) throw new CollaborationError("Document not found.", 404);
    const members = await client.query(`SELECT user_id FROM project_member WHERE project_id=$1 AND user_id=ANY($2::text[])`, [projectId, userIds]);
    if (members.rowCount !== new Set(userIds).size) throw new CollaborationError("Assignments must name project members.");
    for (const userId of new Set(userIds)) {
      await client.query(`INSERT INTO document_assignment(document_id,user_id,assigned_by,due_at) VALUES($1,$2,$3,$4) ON CONFLICT(document_id,user_id) DO UPDATE SET due_at=EXCLUDED.due_at,assigned_by=EXCLUDED.assigned_by,assigned_at=now(),acknowledged_at=NULL`, [documentId, userId, assignedBy, dueAt]);
      await client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href) VALUES($1,$2,'DOCUMENT_ASSIGNMENT','Document assigned to you',$3)`, [userId, projectId, `/admin/projects/${projectId}?tab=documents`]);
    }
    await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'DOCUMENT_ASSIGNED',$3::jsonb)`, [projectId, assignedBy, JSON.stringify({ documentId, userIds: [...new Set(userIds)] })]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}
