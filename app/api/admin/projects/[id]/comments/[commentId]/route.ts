import { NextResponse, type NextRequest } from "next/server";
import { requireProjectAccess, PermissionError, assertSameOrigin } from "@/lib/permissions";
import { canModerateProject, editComment, CollaborationError } from "@/lib/collaboration";
type Context = { params: Promise<{ id: string; commentId: string }> };
const noStore = { "Cache-Control": "no-store" };
const fail = (error: unknown) => {
  const known = error instanceof PermissionError || error instanceof CollaborationError;
  if (!known) console.error("[api/admin/comments]", error);
  return NextResponse.json({ error: known ? error.message : "Could not change comment." }, { status: known ? error.status : 500, headers: noStore });
};
/** body null = delete. Edit: the author only. Delete: the author, or an owner/admin/project manager with edit rights. */
async function change(req: NextRequest, context: Context, body: string | null) {
  try {
    assertSameOrigin(req);
    const { id, commentId } = await context.params;
    const user = await requireProjectAccess(req.headers, id);
    await editComment(id, commentId, user.id, await canModerateProject(user, id), body);
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (error) { return fail(error); }
}
export async function PATCH(req: NextRequest, context: Context) {
  const input = await req.json().catch(() => ({}));
  return change(req, context, typeof input?.body === "string" ? input.body : "");
}
export async function DELETE(req: NextRequest, context: Context) { return change(req, context, null); }
