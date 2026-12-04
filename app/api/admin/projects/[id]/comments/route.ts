import { NextResponse, type NextRequest } from "next/server";
import { requireProjectAccess, PermissionError, assertSameOrigin } from "@/lib/permissions";
import { addComment, listComments, CollaborationError } from "@/lib/collaboration";

type Context = { params: Promise<{ id: string }> };
const fail = (error: unknown) => NextResponse.json({ error: error instanceof Error && (error instanceof PermissionError || error instanceof CollaborationError) ? error.message : "Could not process comment." }, { status: error instanceof PermissionError || error instanceof CollaborationError ? error.status : 500, headers: { "Cache-Control": "no-store" } });
export async function GET(req: NextRequest, { params }: Context) {
  const { id } = await params;
  try { await requireProjectAccess(req.headers, id); return NextResponse.json({ comments: await listComments(id) }, { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return fail(error); }
}
export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params;
  try {
    assertSameOrigin(req);
    const user = await requireProjectAccess(req.headers, id);
    const body = await req.json();
    const commentId = await addComment(id, user.id, String(body.body || ""), Array.isArray(body.mentionIds) ? body.mentionIds : [], body.parentId ? String(body.parentId) : undefined, Array.isArray(body.documentIds) ? body.documentIds : []);
    return NextResponse.json({ id: commentId }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return fail(error); }
}
