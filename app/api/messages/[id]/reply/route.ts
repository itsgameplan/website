import { NextResponse, type NextRequest } from "next/server";
import { assertSameOrigin, PermissionError, requireAdmin } from "@/lib/permissions";
import { errorResponse, noStore, readJson } from "@/lib/intelligence/http";
import { replyContext, sendReply, SendBlockedError } from "@/lib/intelligence/gmail-send";

/**
 * GET  /api/messages/:id/reply — admins: compose defaults (to, subject, quote), whether sending is possible, past replies.
 * POST /api/messages/:id/reply — admins, same-origin: sends { subject, body, clientToken } from the caller's own Gmail
 *                                to the message's sender. Only a person pressing Send reaches this; nothing calls it
 *                                automatically.
 */
type Ctx = { params: Promise<{ id: string }> };

async function messageId(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id < 1) throw new PermissionError("Message not found.", 404);
  return id;
}

function failure(error: unknown) {
  if (error instanceof SendBlockedError) return NextResponse.json({ error: error.message, reason: error.reason }, { status: error.status, headers: noStore });
  return errorResponse(error, "messages:reply");
}

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireAdmin(req.headers);
    return NextResponse.json(await replyContext(user, await messageId(ctx)), { headers: noStore });
  } catch (error) { return failure(error); }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireAdmin(req.headers);
    assertSameOrigin(req);
    const result = await sendReply(user, await messageId(ctx), await readJson(req, 100_000));
    return NextResponse.json(result, { status: result.duplicate ? 200 : 201, headers: noStore });
  } catch (error) { return failure(error); }
}
