import { NextResponse, type NextRequest } from "next/server";
import { addClientComment, CLIENT_COOKIE, sessionClient } from "@/lib/client-portal";
import { assertSameOrigin } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";

/** POST {body}: a signed-in client writes in their project's discussion. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/client/projects/[id]/comments">) {
  const headers = { "Cache-Control": "no-store" };
  try { assertSameOrigin(req); } catch { return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers }); }
  const client = await sessionClient(req.cookies.get(CLIENT_COOKIE)?.value);
  if (!client) return NextResponse.json({ error: "Please sign in again." }, { status: 401, headers });
  const { id } = await ctx.params;
  const input = await req.json().catch(() => null);
  try {
    return NextResponse.json({ id: await addClientComment(client, id, input?.body) }, { status: 201, headers });
  } catch (error) {
    if (error instanceof ProjectError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    console.error("[api/client/comments] failed:", error);
    return NextResponse.json({ error: "Could not send your message." }, { status: 500, headers });
  }
}
