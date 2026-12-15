import Anthropic from "@anthropic-ai/sdk";
import type { FormMessage } from "@/lib/messages";
import { send, sizeOf, textOf, usageOf } from "@/lib/intelligence/ai/client";
import { AiAccountingError, AiBusyError, AiUnavailableError, BudgetExceededError, meteredCall, type Billed } from "@/lib/intelligence/ai/provider";

/**
 * Reply drafts for website form messages, from Claude through the official Anthropic SDK (server side only).
 * Key: ANTHROPIC_API_KEY. Model: AI_DRAFT_MODEL, else ANTHROPIC_FAST_MODEL (no model id in code).
 * The draft only fills the reply box; a person edits it and presses Send.
 * Drafts work without the Intelligence flags, but share its client, budgets and usage records (purpose website:draft, no project).
 *
 * Current models (e.g. Claude Haiku 5.5) always think before answering, and thinking counts toward max_tokens.
 * So the budget leaves room for short thinking plus the 80–140-word reply, and effort is "low" to keep the
 * thinking brief (AI_DRAFT_EFFORT: low | medium | high, or none to omit it for models without effort).
 * The reply's length is set by the prompt, not by max_tokens.
 */
const DRAFT_MAX_TOKENS = 2000;
type Effort = "low" | "medium" | "high";
const draftEffort = (): Effort | null => {
  const raw = (process.env.AI_DRAFT_EFFORT ?? "low").trim().toLowerCase();
  return raw === "low" || raw === "medium" || raw === "high" ? raw : null;
};
export const draftModel = () => (process.env.AI_DRAFT_MODEL || process.env.ANTHROPIC_FAST_MODEL || "").trim();

export const aiConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim() && draftModel());

const KIND_CONTEXT: Record<FormMessage["kind"], string> = {
  venture: "an application to the Gameplan Venture Program (Gameplan backs founders with cash, services or both, for equity)",
  advisory: "an enquiry to Gameplan Advisory (Gameplan runs strategy, governance, marketing, partnerships, launches, sales and events end to end for organisations)",
  contact: "a general message sent through the Gameplan website's contact form",
};

/** The Messages API request for one draft (exported for tests). */
export function draftRequest(m: FormMessage) {
  return {
    model: draftModel(),
    max_tokens: DRAFT_MAX_TOKENS,
    ...(draftEffort() ? { output_config: { effort: draftEffort()! } } : {}),
    system: [
      "You draft first replies for the Gameplan team (Gameplan builds, backs and accelerates ambitious ideas, rooted in sport).",
      "Write a short, warm, professional email reply of 80 to 140 words. No subject line, no placeholders in brackets, no promises about money, dates or outcomes.",
      "Thank them, show you read their message by referring to specifics, and propose a short call as the next step.",
      `Reply in ${m.locale === "ar" ? "Arabic" : "English"}. Sign off as "The Gameplan team".`,
    ].join(" "),
    messages: [{
      role: "user" as const,
      content: [
        `This is ${KIND_CONTEXT[m.kind]}.`,
        `From: ${m.name}${m.company ? ` (${m.company})` : ""}`,
        ...Object.entries(m.answers).map(([q, a]) => `${q}: ${a}`),
        m.notes ? `Notes: ${m.notes}` : "",
        "",
        "Their message:",
        m.message,
      ].filter(Boolean).join("\n"),
    }],
  } satisfies Anthropic.MessageCreateParamsNonStreaming;
}

/** A short, warm first reply the team can edit before sending. Written in the visitor's language. */
export async function draftReply(m: FormMessage, userId: string) {
  const params = draftRequest(m);
  const result = await meteredCall({ projectId: null, userId, analysisId: null, provider: "anthropic", purpose: "website:draft", requestKey: `website:draft:${m.id}`, lane: "interactive" }, sizeOf(params), async () => {
    const response = await send(params, true);
    const billed = { model: response.model, usage: usageOf(response) }, text = textOf(response);
    if (!text || response.stop_reason === "refusal") throw new EmptyDraftError(response.stop_reason ?? "unknown", billed.usage.outputTokens, billed);
    return { text, ...billed };
  });
  return result.text;
}

/** Claude answered without usable text. stopReason says why (max_tokens = ran out of room, refusal = declined). */
export class EmptyDraftError extends Error {
  name = "EmptyDraftError";
  constructor(public stopReason: string, public outputTokens: number, public billed?: Billed) { super(`No draft text (stop_reason ${stopReason}).`); }
}

/** Turns Anthropic API failures into something an admin can act on. Never includes the key or the message. */
export function describeAiError(err: unknown): { status: number; message: string } {
  if (err instanceof EmptyDraftError) {
    if (err.stopReason === "refusal") return { status: 422, message: "Claude declined to draft a reply to this message. Write this one yourself." };
    if (err.stopReason === "max_tokens") return { status: 502, message: "Claude ran out of room before writing the draft. Try again, or set AI_DRAFT_EFFORT=low." };
    return { status: 502, message: "Claude returned an empty draft. Try again." };
  }
  if (err instanceof BudgetExceededError) return { status: 503, message: `${err.message}${err.temporary ? "" : ` Drafts are back ${err.scope === "daily" ? "tomorrow" : "next month"}.`} You can still write the reply yourself.` };
  if (err instanceof AiBusyError) return { status: 409, message: "A draft for this message is already being written. Try again in a moment." };
  if (err instanceof AiAccountingError || err instanceof AiUnavailableError) return { status: 503, message: err.message };
  if (err instanceof Anthropic.APIConnectionTimeoutError) return { status: 504, message: "Anthropic took too long to answer. Try again." };
  if (err instanceof Anthropic.APIConnectionError) return { status: 503, message: "Couldn't reach Anthropic. Try again in a moment." };
  if (err instanceof Anthropic.APIError) {
    const s = err.status ?? 0;
    if (s === 401) return { status: 503, message: "Anthropic rejected the API key. Check ANTHROPIC_API_KEY (a Console key starting with sk-ant-api)." };
    if (s === 403) return { status: 503, message: "This Anthropic API key isn't allowed to use the draft model. Check the key's workspace and AI_DRAFT_MODEL / ANTHROPIC_FAST_MODEL." };
    if (s === 404) return { status: 503, message: "Anthropic doesn't recognise the draft model. Check AI_DRAFT_MODEL / ANTHROPIC_FAST_MODEL." };
    if (s === 402) return { status: 503, message: "The Anthropic account has no credit left. Add credit in the Anthropic Console, then try again." };
    if (s === 429) return { status: 503, message: "Anthropic is rate-limiting requests. Try again in a minute." };
    if (s === 529 || s >= 500) return { status: 503, message: "Anthropic is temporarily overloaded or unavailable. Try again in a minute." };
    if (s === 400) return { status: 502, message: "Anthropic couldn't process this draft request." };
    return { status: 502, message: `Anthropic returned an error (${s || "unknown"}).` };
  }
  return { status: 500, message: "Could not draft a reply." };
}
