import { NextResponse, type NextRequest } from "next/server";
import { pool } from "@/lib/db";
import { requireProjectAccess, PermissionError, assertSameOrigin } from "@/lib/permissions";
import { documentUrl, CollaborationError } from "@/lib/collaboration";
import { assets, storageConfigured } from "@/lib/storage";
type Context = { params: Promise<{ id: string; documentId: string }> };
const fail = (error: unknown) => NextResponse.json({ error: error instanceof PermissionError || error instanceof CollaborationError ? error.message : "Could not open document." }, { status: error instanceof PermissionError || error instanceof CollaborationError ? error.status : 500 });
export async function GET(req: NextRequest, { params }: Context) {
  const { id, documentId } = await params;
  try { await requireProjectAccess(req.headers, id); return NextResponse.redirect(await documentUrl(id, documentId), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return fail(error); }
}
export async function DELETE(req: NextRequest, { params }: Context) {
  const { id, documentId } = await params;
  try { assertSameOrigin(req); const user = await requireProjectAccess(req.headers, id); if (!/^[1-9]\d*$/.test(documentId)) throw new CollaborationError("Document not found.", 404); const manager = user.role === "PROJECT_MANAGER" && Boolean((await pool.query(`SELECT 1 FROM project_member WHERE project_id=$1 AND user_id=$2 AND can_edit`, [id,user.id])).rowCount); const { rows } = await pool.query<{ object_key: string }>(`UPDATE project_document SET deleted_at=now() WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL AND (uploaded_by=$3 OR $4) RETURNING object_key`, [documentId, id, user.id, user.role === "OWNER" || user.role === "ADMIN" || manager]); if (!rows[0]) throw new CollaborationError("Document not found or deletion not allowed.", 404); if (storageConfigured()) await assets().delete(rows[0].object_key).catch(() => console.warn("[documents] private object cleanup pending")); return NextResponse.json({ ok: true }); }
  catch (error) { return fail(error); }
}
