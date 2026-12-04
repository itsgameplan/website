import { NextResponse, type NextRequest } from "next/server";
import { requireProjectAccess, PermissionError, assertSameOrigin } from "@/lib/permissions";
import { editComment, CollaborationError } from "@/lib/collaboration";
import { pool } from "@/lib/db";
type Context = { params: Promise<{ id: string; commentId: string }> };
const fail = (error: unknown) => NextResponse.json({ error: error instanceof PermissionError || error instanceof CollaborationError ? error.message : "Could not change comment." }, { status: error instanceof PermissionError || error instanceof CollaborationError ? error.status : 500 });
async function change(req: NextRequest, context: Context, body: string | null) {
  try { assertSameOrigin(req); const { id, commentId } = await context.params; const user = await requireProjectAccess(req.headers, id); const manager = user.role === "PROJECT_MANAGER" && Boolean((await pool.query(`SELECT 1 FROM project_member WHERE project_id=$1 AND user_id=$2 AND can_edit`, [id,user.id])).rowCount); await editComment(id, commentId, user.id, user.role === "OWNER" || user.role === "ADMIN" || manager, body); return NextResponse.json({ ok: true }); }
  catch (error) { return fail(error); }
}
export async function PATCH(req: NextRequest, context: Context) { const input = await req.json().catch(() => ({})); return change(req, context, String(input.body || "")); }
export async function DELETE(req: NextRequest, context: Context) { return change(req, context, null); }
