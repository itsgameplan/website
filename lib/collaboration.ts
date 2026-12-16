import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { commentSaved } from "@/lib/intelligence/events";
import { assets, storageConfigured } from "@/lib/storage";
import type { AppUser } from "@/lib/permissions";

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
/** Live documents one project can hold (the Documents tab lists up to this many). */
export const MAX_PROJECT_DOCUMENTS = 500;

export async function projectMembers(projectId: string) {
  const { rows } = await pool.query<{ id: string; name: string; email: string }>(
    `SELECT u.id,u.name,u.email FROM project_member m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 ORDER BY u.name`, [projectId]);
  return rows;
}

/* ───────────────────────── comments: paging ───────────────────────── */

export const COMMENT_PAGE_SIZE = 50;
const MAX_PAGE = 100;
/** "Jump to a comment" loads everything from it up to the newest, up to this many comments. */
const AROUND_MAX = 1000;
const ID = /^[1-9]\d{0,18}$/;
const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)\|([1-9]\d{0,18})$/;
/** Microsecond precision in UTC: a JS Date would truncate to milliseconds and break ties between equal timestamps. */
const STAMP = `to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const COMMENT_URL = (projectId: string, id: string) => `/admin/projects/${projectId}?tab=discussion#comment-${id}`;

/** An opaque keyset cursor: the (created_at, id) of the OLDEST comment already shown. */
export const encodeCommentCursor = (at: string, id: string) => Buffer.from(`${at}|${id}`).toString("base64url");
export function decodeCommentCursor(value: string): { at: string; id: string } {
  const match = CURSOR.exec(value.length <= 80 ? Buffer.from(value, "base64url").toString("utf8") : "");
  if (!match) throw new CollaborationError("Invalid page cursor.");
  return { at: match[1], id: match[2] };
}

export type CommentPage = { ids: string[]; hasMore: boolean; nextCursor: string | null; reached: boolean };

/**
 * Which comments make up one page, oldest first. With no options: the NEWEST `limit` comments. `before`: the
 * `limit` comments just older than that cursor. `around`: every comment from that one to the newest (so a
 * notification link to an old comment can be shown and scrolled to); `reached` is false when it is further back
 * than AROUND_MAX comments, in which case the newest page is returned instead. Ordered by (created_at, id), so
 * identical timestamps page without gaps or repeats. `clientOnly` leaves out comments hidden from the portal.
 * Shared by the staff and the client discussion.
 */
export async function commentPage(projectId: string, opts: { clientOnly: boolean; before?: string | null; around?: string | null; limit?: number }): Promise<CommentPage> {
  if (!ID.test(projectId)) throw new CollaborationError("Project not found.", 404);
  const limit = Math.min(MAX_PAGE, Math.max(1, Math.trunc(opts.limit ?? COMMENT_PAGE_SIZE) || COMMENT_PAGE_SIZE));
  const base = `c.project_id=$1 AND (NOT $2::boolean OR c.client_visible)`;
  const args = [projectId, opts.clientOnly];
  type Key = { id: string; at: string };
  const older = async (key: Key) => Boolean((await pool.query(`SELECT 1 FROM project_comment c WHERE ${base} AND (c.created_at,c.id) < ($3::timestamptz,$4::bigint) LIMIT 1`, [...args, key.at, key.id])).rowCount);
  const finish = (asc: Key[], hasMore: boolean): CommentPage =>
    ({ ids: asc.map((k) => k.id), hasMore, nextCursor: hasMore && asc[0] ? encodeCommentCursor(asc[0].at, asc[0].id) : null, reached: true });

  if (opts.around) {
    if (!ID.test(opts.around)) throw new CollaborationError("Comment not found.", 404);
    const target = (await pool.query<Key>(`SELECT c.id::text AS id, ${STAMP} AS at FROM project_comment c WHERE ${base} AND c.id=$3`, [...args, opts.around])).rows[0];
    if (!target) throw new CollaborationError("Comment not found.", 404);
    const { rows } = await pool.query<Key>(`SELECT c.id::text AS id, ${STAMP} AS at FROM project_comment c WHERE ${base} AND (c.created_at,c.id) >= ($3::timestamptz,$4::bigint)
      ORDER BY c.created_at ASC, c.id ASC LIMIT ${AROUND_MAX + 1}`, [...args, target.at, target.id]);
    if (rows.length <= AROUND_MAX) return finish(rows, await older(rows[0]));
    return { ...(await commentPage(projectId, { clientOnly: opts.clientOnly, limit })), reached: false };
  }
  const cursor = opts.before ? decodeCommentCursor(opts.before) : null;
  const { rows } = await pool.query<Key>(`SELECT c.id::text AS id, ${STAMP} AS at FROM project_comment c WHERE ${base}
    ${cursor ? "AND (c.created_at,c.id) < ($3::timestamptz,$4::bigint)" : ""} ORDER BY c.created_at DESC, c.id DESC LIMIT ${limit + 1}`,
    cursor ? [...args, cursor.at, cursor.id] : args);
  return finish(rows.slice(0, limit).reverse(), rows.length > limit);
}

/* ───────────────────────── comments: staff side ───────────────────────── */

export type StaffComment = {
  id: string; project_id: string; parent_id: string | null; body: string | null; edited_at: string | null; deleted_at: string | null; created_at: string;
  client_visible: boolean; author_id: string | null; author_name: string | null; from_client: boolean;
  mentions: string[]; attachments: { id: string; name: string | null; removed: boolean }[];
  /** what the server will allow THIS viewer to do, so the UI shows exactly those controls */
  can_edit: boolean; can_delete: boolean;
};
/** `finance`: what this person may do with the project's finance-only documents (signed contracts). Left out = nothing. */
export type StaffViewer = { userId: string; canModerate: boolean; finance?: FinanceLevel };
export type FinanceLevel = "none" | "view" | "edit";

/** Mirrors requireFinanceAccess for someone already known to be on the project: admins and finance edit, a project manager with the grant views. */
export async function projectFinanceLevel(user: Pick<AppUser, "id" | "role">, projectId: string): Promise<FinanceLevel> {
  if (user.role === "OWNER" || user.role === "ADMIN" || user.role === "FINANCE") return "edit";
  if (user.role !== "PROJECT_MANAGER" || !ID.test(projectId)) return "none";
  return (await pool.query(`SELECT 1 FROM project_member WHERE project_id=$1 AND user_id=$2 AND can_view_finance`, [projectId, user.id])).rowCount ? "view" : "none";
}

/** Owner and admin, or a project manager with edit rights on this project, may moderate (delete) any comment or document. */
export async function canModerateProject(user: Pick<AppUser, "id" | "role">, projectId: string) {
  if (user.role === "OWNER" || user.role === "ADMIN") return true;
  if (user.role !== "PROJECT_MANAGER" || !ID.test(projectId)) return false;
  return Boolean((await pool.query(`SELECT 1 FROM project_member WHERE project_id=$1 AND user_id=$2 AND can_edit`, [projectId, user.id])).rowCount);
}

/**
 * A page of the project discussion for staff, oldest first within the page (see commentPage). A deleted comment
 * keeps its place but never its text, mentions or attachments. The mention and attachment subqueries run only
 * for the (at most 100) comments of the page, on the primary keys of their tables.
 */
export async function listComments(projectId: string, viewer: StaffViewer, opts: { before?: string | null; around?: string | null; limit?: number } = {}) {
  const page = await commentPage(projectId, { clientOnly: false, ...opts });
  if (!page.ids.length) return { comments: [] as StaffComment[], hasMore: false, nextCursor: null as string | null, reached: page.reached };
  const { rows } = await pool.query(`SELECT c.id,c.project_id,c.parent_id,CASE WHEN c.deleted_at IS NULL THEN c.body END AS body,c.edited_at,c.deleted_at,c.created_at,c.client_visible,
    u.id AS author_id,COALESCE(u.name,ca.name) AS author_name,(c.client_author_id IS NOT NULL) AS from_client,
    CASE WHEN c.deleted_at IS NULL THEN COALESCE((SELECT json_agg(cm.user_id) FROM project_comment_mention cm WHERE cm.comment_id=c.id),'[]'::json) ELSE '[]'::json END AS mentions,
    CASE WHEN c.deleted_at IS NULL THEN COALESCE((SELECT json_agg(json_build_object('id',d.id::text,'name',CASE WHEN d.deleted_at IS NULL AND NOT d.finance_only THEN d.original_name END,'removed',d.deleted_at IS NOT NULL OR d.finance_only) ORDER BY d.id)
      FROM comment_attachment a JOIN project_document d ON d.id=a.document_id WHERE a.comment_id=c.id),'[]'::json) ELSE '[]'::json END AS attachments
    FROM project_comment c LEFT JOIN "user" u ON u.id=c.author_id LEFT JOIN client_account ca ON ca.id=c.client_author_id
    WHERE c.project_id=$1 AND c.id=ANY($2::bigint[]) ORDER BY c.created_at ASC, c.id ASC`, [projectId, page.ids]);
  const comments = rows.map((r) => {
    const live = r.deleted_at == null;
    const mine = r.author_id != null && r.author_id === viewer.userId;
    return {
      ...r, id: String(r.id), project_id: String(r.project_id), parent_id: r.parent_id == null ? null : String(r.parent_id),
      edited_at: r.edited_at ? new Date(r.edited_at).toISOString() : null, deleted_at: r.deleted_at ? new Date(r.deleted_at).toISOString() : null, created_at: new Date(r.created_at).toISOString(),
      // staff can only ever edit their own words; a client's message can be removed but never rewritten
      can_edit: live && mine, can_delete: live && (mine || viewer.canModerate),
    } as StaffComment;
  });
  return { comments, hasMore: page.hasMore, nextCursor: page.nextCursor, reached: page.reached };
}

type Queryable = Pick<PoolClient, "query">;

/** Only live (not archived) projects take new discussion or documents. Locks the project row for the transaction. */
async function lockLiveProject(db: Queryable, projectId: string) {
  if (!ID.test(projectId)) throw new CollaborationError("Project not found.", 404);
  const { rows } = await db.query<{ archived: boolean }>(`SELECT archived FROM project WHERE id=$1 FOR SHARE`, [projectId]);
  if (!rows[0]) throw new CollaborationError("Project not found.", 404);
  if (rows[0].archived) throw new CollaborationError("This project is archived.", 409);
}

/** Written by Project Intelligence from an approved email suggestion: private, so never shown in the client portal. */
const FROM_EMAIL = /^\[[^\]\n]{1,80} \u00b7 from email, approved by /;

/**
 * `options.clientVisible: false` keeps a comment away from the client portal. Comments Project Intelligence writes
 * from emails ("[Note · from email, approved by …]") are always kept away, whether or not the caller says so.
 */
export async function addComment(projectId: string, authorId: string, body: string, mentionIds: string[], parentId?: string, documentIds: string[] = [], options: { clientVisible?: boolean; /** a note an approved suggestion writes: never read back by the AI */ fromAi?: boolean } = {}) {
  if (!body.trim() || body.length > 5000) throw new CollaborationError("Comment must be 1–5000 characters.");
  if (mentionIds.length > 50 || mentionIds.some((id) => typeof id !== "string" || id.length > 255) || documentIds.length > 20 || documentIds.some((id) => !/^[1-9]\d*$/.test(String(id))) || (parentId && !/^[1-9]\d*$/.test(parentId))) throw new CollaborationError("Invalid mentions or attachments.");
  const clientVisible = options.clientVisible !== false && !FROM_EMAIL.test(body.trim());
  const docIds = [...new Set(documentIds.map(String))];
  let saved = "";
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockLiveProject(client, projectId);
    if (parentId) {
      const parent = await client.query(`SELECT 1 FROM project_comment WHERE id=$1 AND project_id=$2`, [parentId, projectId]);
      if (!parent.rowCount) throw new CollaborationError("Reply target not found.", 404);
    }
    const members = await client.query<{ user_id: string }>(`SELECT user_id FROM project_member WHERE project_id=$1 AND user_id=ANY($2::text[])`, [projectId, mentionIds]);
    if (members.rowCount !== new Set(mentionIds).size) throw new CollaborationError("Mentions must name project members.");
    const docs = await client.query(`SELECT id FROM project_document WHERE project_id=$1 AND id=ANY($2::bigint[]) AND deleted_at IS NULL AND NOT finance_only`, [projectId, docIds]);
    if (docs.rowCount !== docIds.length) throw new CollaborationError("Attachment not found.");
    const { rows } = await client.query<{ id: string }>(`INSERT INTO project_comment(project_id,author_id,parent_id,body,client_visible) VALUES($1,$2,$3,$4,$5) RETURNING id`, [projectId, authorId, parentId || null, body.trim(), clientVisible]);
    const id = String(rows[0].id);
    for (const userId of new Set(mentionIds)) await client.query(`INSERT INTO project_comment_mention(comment_id,user_id) VALUES($1,$2)`, [id, userId]);
    // one notification per active team member (never the author, never someone whose access was switched off);
    // a mention outranks the general "new comment", and nobody gets both
    await client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href)
      SELECT pm.user_id,$1,CASE WHEN pm.user_id=ANY($4::text[]) THEN 'MENTION' ELSE 'NEW_COMMENT' END,
        CASE WHEN pm.user_id=ANY($4::text[]) THEN 'You were mentioned in a project discussion' ELSE 'New project comment' END,$3
      FROM project_member pm JOIN app_user_role r ON r.user_id=pm.user_id AND r.disabled_at IS NULL
      WHERE pm.project_id=$1 AND pm.user_id<>$2`, [projectId, authorId, COMMENT_URL(projectId, id), mentionIds]);
    for (const documentId of docIds) await client.query(`INSERT INTO comment_attachment(comment_id,document_id) VALUES($1,$2)`, [id, documentId]);
    await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'COMMENT_ADDED',$3::jsonb)`, [projectId, authorId, JSON.stringify({ commentId: id, ...(clientVisible ? {} : { internal: true }) })]);
    await client.query("COMMIT");
    saved = id;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  if (!options.fromAi) await commentSaved(projectId, saved);
  return saved;
}

/**
 * Edits (body given) or deletes (body null) a comment. Only the AUTHOR can edit, so nobody, staff included, can
 * rewrite a client's words (client messages have no staff author). The author or a moderator can delete. A
 * deleted comment is hidden everywhere (no reader gets its text, mentions or attachments) and its notifications go,
 * but the row keeps its text: deleting must not destroy the only record of what a client wrote.
 */
export async function editComment(projectId: string, id: string, actorId: string, canModerate: boolean, body: string | null) {
  if (!ID.test(id)) throw new CollaborationError("Comment not found.", 404);
  if (body !== null && (!body.trim() || body.length > 5000)) throw new CollaborationError("Comment must be 1–5000 characters.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockLiveProject(client, projectId);
    const row = (await client.query<{ author_id: string | null; client_author_id: string | null }>(
      `SELECT author_id, client_author_id FROM project_comment WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL FOR UPDATE`, [id, projectId])).rows[0];
    if (!row) throw new CollaborationError("Comment not found.", 404);
    const mine = row.author_id != null && row.author_id === actorId;
    if (body !== null) {
      if (!mine) throw new CollaborationError(row.client_author_id ? "A client's message can't be edited." : "You can only edit your own comments.", 403);
      await client.query(`UPDATE project_comment SET body=$2, edited_at=now() WHERE id=$1`, [id, body.trim()]);
    } else {
      if (!mine && !canModerate) throw new CollaborationError("You can't delete this comment.", 403);
      await client.query(`UPDATE project_comment SET deleted_at=now() WHERE id=$1`, [id]);
      await client.query(`DELETE FROM project_notification WHERE project_id=$1 AND href=$2`, [projectId, COMMENT_URL(projectId, id)]);
      await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'COMMENT_DELETED',$3::jsonb)`, [projectId, actorId, JSON.stringify({ commentId: id, ownComment: mine, clientComment: row.client_author_id != null })]);
    }
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

/* ───────────────────────── documents ───────────────────────── */

export async function listDocuments(projectId: string, viewer: StaffViewer) {
  const { rows } = await pool.query(`SELECT d.id,d.original_name,d.content_type,d.byte_size,d.description,d.created_at,d.finance_only,d.uploaded_by,u.name AS uploaded_by_name,
    (CASE WHEN d.finance_only THEN $4='edit' ELSE d.uploaded_by=$2 OR $3::boolean END) AS can_delete,
    COALESCE((SELECT json_agg(json_build_object('userId',a.user_id,'name',au.name,'dueAt',a.due_at,'acknowledgedAt',a.acknowledged_at)) FROM document_assignment a JOIN "user" au ON au.id=a.user_id WHERE a.document_id=d.id),'[]'::json) AS assignments
    FROM project_document d LEFT JOIN "user" u ON u.id=d.uploaded_by WHERE d.project_id=$1 AND d.deleted_at IS NULL AND (NOT d.finance_only OR $4<>'none') ORDER BY d.created_at DESC, d.id DESC LIMIT ${MAX_PROJECT_DOCUMENTS}`, [projectId, viewer.userId, viewer.canModerate, viewer.finance ?? "none"]);
  return rows.map((r) => ({ ...r, can_delete: Boolean(r.can_delete) }));
}

async function assertRoomForDocument(db: Queryable, projectId: string) {
  const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM project_document WHERE project_id=$1 AND deleted_at IS NULL`, [projectId]);
  if (rows[0].n >= MAX_PROJECT_DOCUMENTS) throw new CollaborationError(`A project holds up to ${MAX_PROJECT_DOCUMENTS} documents. Delete some first.`, 409);
}

export async function uploadDocument(projectId: string, userId: string, file: File, description: string, financeOnly = false) {
  const name = file.name.replace(/[\\/\x00-\x1f]/g, "_").slice(0, 180);
  const ext = name.split(".").pop()?.toLowerCase() || "";
  if (!name || !allowed[ext]?.includes(file.type)) throw new CollaborationError("Unsupported document format.");
  if (file.size < 1 || file.size > MAX_DOCUMENT_BYTES) throw new CollaborationError("Document must be 20 MB or smaller.", 413);
  if (!storageConfigured()) throw new CollaborationError("Private object storage is unavailable.", 503);
  // refuse before the bytes go to storage, so a rejected upload never leaves an orphan object
  await lockLiveProject(pool, projectId);
  await assertRoomForDocument(pool, projectId);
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
    await lockLiveProject(client, projectId);
    await assertRoomForDocument(client, projectId);
    const { rows } = await client.query<{ id: string }>(`INSERT INTO project_document(project_id,uploaded_by,original_name,content_type,byte_size,object_key,description,finance_only) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [projectId, userId, name, file.type, file.size, key, description.slice(0, 500) || null, financeOnly]);
    await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'DOCUMENT_UPLOADED',$3::jsonb)`, [projectId, userId, JSON.stringify({ documentId: rows[0].id, name })]);
    await client.query("COMMIT");
    return rows[0].id;
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); await assets().delete(key).catch(() => {}); throw error; }
  finally { client.release(); }
}

/** A short-lived download link. A finance-only document is "not found" for anyone without finance access. */
export async function documentUrl(projectId: string, documentId: string, finance: FinanceLevel = "none") {
  if (!/^[1-9]\d*$/.test(documentId)) throw new CollaborationError("Document not found.", 404);
  const { rows } = await pool.query<{ object_key: string; original_name: string }>(`SELECT object_key, original_name FROM project_document WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL AND (NOT finance_only OR $3)`, [documentId, projectId, finance !== "none"]);
  if (!rows[0]) throw new CollaborationError("Document not found.", 404);
  // always a download (never rendered inline at the storage origin), under its original file name
  const ascii = rows[0].original_name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return assets().url(rows[0].object_key, { expiresIn: 60, responseContentDisposition: `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(rows[0].original_name)}` });
}

/**
 * Deletes a document: its uploader or a moderator. Comments that pointed at it keep a "removed" marker. Returns
 * the storage key, which the caller removes from private storage once the database change is committed.
 */
export async function deleteDocument(projectId: string, documentId: string, userId: string, canModerate: boolean, finance: FinanceLevel = "none") {
  if (!ID.test(documentId)) throw new CollaborationError("Document not found.", 404);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockLiveProject(client, projectId);
    const doc = (await client.query<{ object_key: string; uploaded_by: string | null; original_name: string; finance_only: boolean; in_use: boolean }>(
      `SELECT object_key, uploaded_by, original_name, finance_only, EXISTS (SELECT 1 FROM project_contract c WHERE c.document_id=project_document.id) AS in_use FROM project_document WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL FOR UPDATE`, [documentId, projectId])).rows[0];
    if (!doc || (doc.finance_only && finance === "none")) throw new CollaborationError("Document not found.", 404);
    if (doc.in_use) throw new CollaborationError("This is the project's signed contract. Detach it in Financials first.", 409);
    if (doc.finance_only ? finance !== "edit" : doc.uploaded_by !== userId && !canModerate) throw new CollaborationError("You can't delete this document.", 403);
    await client.query(`UPDATE project_document SET deleted_at=now() WHERE id=$1`, [documentId]);
    await client.query(`DELETE FROM document_assignment WHERE document_id=$1`, [documentId]);
    await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'DOCUMENT_DELETED',$3::jsonb)`, [projectId, userId, JSON.stringify({ documentId, name: doc.original_name })]);
    await client.query("COMMIT");
    return doc.object_key;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

export async function assignDocument(projectId: string, documentId: string, assignedBy: string, userIds: string[], dueAt: string | null) {
  if (!userIds.length) throw new CollaborationError("Select at least one member.");
  if (!/^[1-9]\d*$/.test(documentId) || userIds.length > 100 || userIds.some((id) => typeof id !== "string" || !id || id.length > 255)) throw new CollaborationError("Invalid document assignment.");
  if (dueAt && Number.isNaN(Date.parse(dueAt))) throw new CollaborationError("Invalid due date.");
  const ids = [...new Set(userIds)];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockLiveProject(client, projectId);
    const doc = await client.query(`SELECT 1 FROM project_document WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL AND NOT finance_only FOR UPDATE`, [documentId, projectId]);
    if (!doc.rowCount) throw new CollaborationError("Document not found.", 404);
    const members = await client.query(`SELECT pm.user_id FROM project_member pm JOIN app_user_role r ON r.user_id=pm.user_id AND r.disabled_at IS NULL WHERE pm.project_id=$1 AND pm.user_id=ANY($2::text[])`, [projectId, ids]);
    if (members.rowCount !== ids.length) throw new CollaborationError("Assignments must name active project members.");
    const before = await client.query<{ user_id: string; due_at: Date | null; acknowledged_at: Date | null }>(`SELECT user_id, due_at, acknowledged_at FROM document_assignment WHERE document_id=$1 AND user_id=ANY($2::text[])`, [documentId, ids]);
    const had = new Map(before.rows.map((r) => [r.user_id, r]));
    const due = dueAt ? new Date(dueAt).getTime() : null;
    for (const userId of ids) {
      await client.query(`INSERT INTO document_assignment(document_id,user_id,assigned_by,due_at) VALUES($1,$2,$3,$4) ON CONFLICT(document_id,user_id) DO UPDATE SET due_at=EXCLUDED.due_at,assigned_by=EXCLUDED.assigned_by,assigned_at=now(),acknowledged_at=NULL`, [documentId, userId, assignedBy, dueAt]);
      // tell people about NEW work only: not yourself, and not a repeat of an assignment that nothing changed in
      const prior = had.get(userId);
      const unchanged = prior && !prior.acknowledged_at && (prior.due_at ? prior.due_at.getTime() : null) === due;
      if (userId !== assignedBy && !unchanged) await client.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href) VALUES($1,$2,'DOCUMENT_ASSIGNMENT','Document assigned to you',$3)`, [userId, projectId, `/admin/projects/${projectId}?tab=documents`]);
    }
    await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'DOCUMENT_ASSIGNED',$3::jsonb)`, [projectId, assignedBy, JSON.stringify({ documentId, userIds: ids })]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}
