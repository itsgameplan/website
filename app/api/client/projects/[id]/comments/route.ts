import { NextResponse, type NextRequest } from "next/server";
import { addClientComment, clientComments, CLIENT_COOKIE, sessionClient } from "@/lib/client-portal";
import { assertSameOrigin } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";

const headers = { "Cache-Control": "no-store" };
const failure = (error: unknown, fallback: string) => {
  if (error instanceof ProjectError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
  console.error("[api/client/comments] failed:", error);
  return NextResponse.json({ error: fallback }, { status: 500, headers });
};

/**
 * GET ?before=<cursor>: the page of discussion messages just older than the cursor (omit it for the newest page).
 * Only for a client linked to this project; hidden comments, documents and staff details are never part of it.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/client/projects/[id]/comments">) {
  const client = await sessionClient(req.cookies.get(CLIENT_COOKIE)?.value);
  if (!client) return NextResponse.json({ error: "Please sign in again." }, { status: 401, headers });
  const { id } = await ctx.params;
  try { return NextResponse.json(await clientComments(client, id, { before: req.nextUrl.searchParams.get("before") }), { headers }); }
  catch (error) { return failure(error, "Could not load earlier messages."); }
}

/** POST {body}: a signed-in client writes in their project's discussion. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/client/projects/[id]/comments">) {
  try { assertSameOrigin(req); } catch { return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers }); }
  const client = await sessionClient(req.cookies.get(CLIENT_COOKIE)?.value);
  if (!client) return NextResponse.json({ error: "Please sign in again." }, { status: 401, headers });
  const { id } = await ctx.params;
  const input = await req.json().catch(() => null);
  try { return NextResponse.json({ id: await addClientComment(client, id, input?.body) }, { status: 201, headers }); }
  catch (error) { return failure(error, "Could not send your message."); }
}
