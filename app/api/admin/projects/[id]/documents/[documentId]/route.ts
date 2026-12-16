import { NextResponse, type NextRequest } from "next/server";
import { requireProjectAccess, PermissionError, assertSameOrigin } from "@/lib/permissions";
import { canModerateProject, deleteDocument, documentUrl, projectFinanceLevel, CollaborationError } from "@/lib/collaboration";
import { assets, storageConfigured } from "@/lib/storage";
type Context = { params: Promise<{ id: string; documentId: string }> };
const fail = (error: unknown) => {
  const known = error instanceof PermissionError || error instanceof CollaborationError;
  if (!known) console.error("[api/admin/documents]", error);
  return NextResponse.json({ error: known ? error.message : "Could not open document." }, { status: known ? error.status : 500 });
};
export async function GET(req: NextRequest, { params }: Context) {
  const { id, documentId } = await params;
  try { const user = await requireProjectAccess(req.headers, id); return NextResponse.redirect(await documentUrl(id, documentId, await projectFinanceLevel(user, id)), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return fail(error); }
}
/** The uploader, or an owner/admin/project manager with edit rights, deletes a document (kept in the activity log). */
export async function DELETE(req: NextRequest, { params }: Context) {
  const { id, documentId } = await params;
  try {
    assertSameOrigin(req);
    const user = await requireProjectAccess(req.headers, id);
    const key = await deleteDocument(id, documentId, user.id, await canModerateProject(user, id), await projectFinanceLevel(user, id));
    if (storageConfigured()) await assets().delete(key).catch(() => console.warn("[documents] private object cleanup pending"));
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return fail(error); }
}
