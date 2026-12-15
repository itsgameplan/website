import { NextResponse } from "next/server";
import { draftReply, emailThread, ensureBrief, runThreadAction } from "@/lib/intelligence/email-inbox";
import { sendThreadReply, threadReplyContext, SendBlockedError } from "@/lib/intelligence/gmail-send";
import { AccessError, isId } from "@/lib/intelligence/access";
import { AiAccountingError, AiBusyError, AiResponseError, AiUnavailableError, BudgetExceededError } from "@/lib/intelligence/ai/provider";
import { noStore, readJson, withUser } from "@/lib/intelligence/http";

type Ctx = { params: Promise<{ id: string }> };
const valid = (id: string) => { if (!isId(id)) throw new AccessError("Thread not found.", 404); return id; };

/** Runs an AI request the member asked for; when the model can't answer, they see why (budget, rate limit, setup). */
async function withAi<T>(run: () => Promise<T>) {
  try { return await run(); }
  catch (error) {
    if (error instanceof AiBusyError) return NextResponse.json({ error: error.message }, { status: 409, headers: noStore });
    if (error instanceof AiResponseError || error instanceof AiAccountingError || error instanceof AiUnavailableError || error instanceof BudgetExceededError) {
      console.warn("[intelligence] email AI request failed", { error: error.constructor.name });
      return NextResponse.json({ error: error.message }, { status: 503, headers: noStore });
    }
    throw error;
  }
}

/** One of the member's own threads: messages, projects it is filed under, its AI brief and whether a reply can be sent. */
export async function GET(req: Request, { params }: Ctx) {
  return withUser(req, "email:thread", async (user) => {
    const id = valid((await params).id);
    return { ...(await emailThread(user, id)), reply: await threadReplyContext(user, id) };
  });
}

/**
 * POST {action:"brief", force?}                    → (re)writes the one-sentence AI summary and recommended action
 *      {action:"draft"}                            → returns an AI reply draft to send or edit (nothing is sent)
 *      {action:"reply", body, clientToken}         → sends the reply from the member's own Gmail (only on their click)
 *      {action:"assign", projectId, share?}        → files the thread under a project
 *      {action:"task", projectId, title}           → creates a task on a project the member can edit
 *      {action:"ignore"} | {action:"done"} | {action:"undone"}
 */
export async function POST(req: Request, { params }: Ctx) {
  return withUser(req, "email:thread", async (user) => {
    const id = valid((await params).id);
    const body = await readJson(req, 100_000);
    if (body.action === "brief") return withAi(async () => ({ brief: await ensureBrief(user, id, body.force === true) }));
    if (body.action === "draft") return withAi(() => draftReply(user, id));
    if (body.action === "reply") {
      try { return await sendThreadReply(user, id, body); }
      catch (error) {
        if (error instanceof SendBlockedError) return NextResponse.json({ error: error.message, reason: error.reason }, { status: error.status, headers: noStore });
        throw error;
      }
    }
    return runThreadAction(user, id, body);
  }, { write: true });
}
