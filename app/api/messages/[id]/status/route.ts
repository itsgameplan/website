import { NextResponse, type NextRequest } from "next/server";
import { assertSameOrigin, PermissionError, requireAdmin } from "@/lib/permissions";
import { markInbox, markReplied, MessageNotFoundError } from "@/lib/message-inbox";

/** POST /api/messages/:id/status — admins, same-origin: { box: "replied" | "inbox" } moves a message by hand. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAdmin(req.headers);
    assertSameOrigin(req);
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id < 1) throw new MessageNotFoundError();
    const body = await req.json().catch(() => null) as { box?: unknown } | null;
    if (body?.box === "replied") await markReplied(id, user.id, "MANUAL");
    else if (body?.box === "inbox") await markInbox(id);
    else return NextResponse.json({ error: "Send { box: \"replied\" } or { box: \"inbox\" }." }, { status: 400 });
    return NextResponse.json({ ok: true, box: body.box }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PermissionError || error instanceof MessageNotFoundError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[api/messages/status]", error instanceof Error ? error.name : "error");
    return NextResponse.json({ error: "Could not move the message." }, { status: 500 });
  }
}
