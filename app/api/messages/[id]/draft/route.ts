import { NextResponse, type NextRequest } from "next/server";
import { assertSameOrigin, requireAdmin } from "@/lib/permissions";
import { getMessage } from "@/lib/messages";
import { aiConfigured, describeAiError, draftModel, draftReply, EmptyDraftError } from "@/lib/ai";

/** POST /api/messages/:id/draft — admins only: a Claude-drafted first reply (Anthropic API). Never sends anything. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req.headers).catch(() => null);
  if (!admin) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  try { assertSameOrigin(req); } catch { return NextResponse.json({ error: "Invalid request origin." }, { status: 403 }); }
  if (!aiConfigured()) return NextResponse.json({ error: "AI drafts need ANTHROPIC_API_KEY and a model (AI_DRAFT_MODEL or ANTHROPIC_FAST_MODEL)." }, { status: 503 });

  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: "Bad message id." }, { status: 400 });
  const message = await getMessage(id);
  if (!message) return NextResponse.json({ error: "Message not found." }, { status: 404 });

  try {
    const draft = await draftReply(message, admin.id);
    return NextResponse.json({ draft, model: draftModel() }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const { status, message: error } = describeAiError(err);
    // error class, HTTP status / stop reason and token count only: never the prompt, the visitor's message or the key
    const detail = err instanceof EmptyDraftError ? `stop_reason=${err.stopReason} output_tokens=${err.outputTokens}`
      : err instanceof Error && "status" in err ? `status=${String((err as { status: unknown }).status)}` : "";
    console.error("[api/messages/draft] draft failed:", err instanceof Error ? err.name : "error", detail);
    return NextResponse.json({ error }, { status });
  }
}
