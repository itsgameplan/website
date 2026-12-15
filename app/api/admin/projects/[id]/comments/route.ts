import { NextResponse, type NextRequest } from "next/server";
import { requireProjectAccess, PermissionError, assertSameOrigin } from "@/lib/permissions";
import { addComment, canModerateProject, listComments, CollaborationError } from "@/lib/collaboration";

type Context = { params: Promise<{ id: string }> };
const noStore = { "Cache-Control": "no-store" };
const fail = (error: unknown) => {
  const known = error instanceof PermissionError || error instanceof CollaborationError;
  if (!known) console.error("[api/admin/comments]", error);
  return NextResponse.json({ error: known ? error.message : "Could not process comment." }, { status: known ? error.status : 500, headers: noStore });
};

/**
 * GET: the newest page of the discussion, oldest first, as { comments, hasMore, nextCursor }.
 * ?before=<cursor>: the page just older than the cursor. ?around=<commentId>: every comment from that one to the
 * newest (what a notification link needs). Each comment says whether THIS user may edit / delete it.
 */
export async function GET(req: NextRequest, { params }: Context) {
  const { id } = await params;
  try {
    const user = await requireProjectAccess(req.headers, id);
    const q = req.nextUrl.searchParams;
    const page = await listComments(id, { userId: user.id, canModerate: await canModerateProject(user, id) }, { before: q.get("before"), around: q.get("around") });
    return NextResponse.json(page, { headers: noStore });
  } catch (error) { return fail(error); }
}
export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params;
  try {
    assertSameOrigin(req);
    const user = await requireProjectAccess(req.headers, id);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") throw new CollaborationError("Invalid request.");
    const commentId = await addComment(id, user.id, typeof body.body === "string" ? body.body : "", Array.isArray(body.mentionIds) ? body.mentionIds : [], body.parentId ? String(body.parentId) : undefined, Array.isArray(body.documentIds) ? body.documentIds : []);
    return NextResponse.json({ id: commentId }, { status: 201, headers: noStore });
  } catch (error) { return fail(error); }
}
