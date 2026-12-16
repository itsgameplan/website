import { NextResponse, type NextRequest } from "next/server";
import { pool } from "@/lib/db";
import { requireProjectAccess, PermissionError, assertSameOrigin } from "@/lib/permissions";
import { assignDocument, projectFinanceLevel, CollaborationError } from "@/lib/collaboration";
type Context = { params: Promise<{ id: string; documentId: string }> };
const fail = (error: unknown) => NextResponse.json({ error: error instanceof PermissionError || error instanceof CollaborationError ? error.message : "Could not change assignment." }, { status: error instanceof PermissionError || error instanceof CollaborationError ? error.status : 500 });
export async function POST(req: NextRequest, { params }: Context) {
  const { id, documentId } = await params;
  try { assertSameOrigin(req); const user = await requireProjectAccess(req.headers, id); const input = await req.json().catch(() => null); if (!input || typeof input !== "object") throw new CollaborationError("Invalid request."); await assignDocument(id, documentId, user.id, Array.isArray(input.userIds) ? input.userIds : [], input.dueAt || null); return NextResponse.json({ ok: true }); }
  catch (error) { return fail(error); }
}
export async function PATCH(req: NextRequest, { params }: Context) {
  const { id, documentId } = await params;
  try { assertSameOrigin(req); const user = await requireProjectAccess(req.headers, id); if (!/^[1-9]\d*$/.test(documentId)) throw new CollaborationError("Assignment not found.", 404); const { rowCount } = await pool.query(`UPDATE document_assignment SET acknowledged_at=now() WHERE document_id=$1 AND user_id=$2 AND EXISTS (SELECT 1 FROM project_document WHERE id=$1 AND project_id=$3 AND deleted_at IS NULL AND (NOT finance_only OR $4))`, [documentId, user.id, id, (await projectFinanceLevel(user, id)) !== "none"]); if (!rowCount) throw new CollaborationError("Assignment not found.", 404); return NextResponse.json({ ok: true }); }
  catch (error) { return fail(error); }
}
