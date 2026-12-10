import Anthropic from "@anthropic-ai/sdk";
import type { FormMessage } from "@/lib/messages";

/**
 * Reply drafts for website form messages, from Claude through the official Anthropic SDK (server side only).
 * Key: ANTHROPIC_API_KEY. Model: AI_DRAFT_MODEL, else ANTHROPIC_FAST_MODEL (no model id in code).
 * The draft only fills the reply box; a person edits it and presses Send.
 */
export const draftModel = () => (process.env.AI_DRAFT_MODEL || process.env.ANTHROPIC_FAST_MODEL || "").trim();

export const aiConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim() && draftModel());

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 2 }));

const KIND_CONTEXT: Record<FormMessage["kind"], string> = {
  venture: "an application to the Gameplan Venture Program (Gameplan backs founders with cash, services or both, for equity)",
  advisory: "an enquiry to Gameplan Advisory (Gameplan runs strategy, governance, marketing, partnerships, launches, sales and events end to end for organisations)",
  contact: "a general message sent through the Gameplan website's contact form",
};

/** A short, warm first reply the team can edit before sending. Written in the visitor's language. */
export async function draftReply(m: FormMessage) {
  const response = await anthropic().messages.create({
    model: draftModel(),
    max_tokens: 400,
    system: [
      "You draft first replies for the Gameplan team (Gameplan builds, backs and accelerates ambitious ideas, rooted in sport).",
      "Write a short, warm, professional email reply of 80 to 140 words. No subject line, no placeholders in brackets, no promises about money, dates or outcomes.",
      "Thank them, show you read their message by referring to specifics, and propose a short call as the next step.",
      `Reply in ${m.locale === "ar" ? "Arabic" : "English"}. Sign off as "The Gameplan team".`,
    ].join(" "),
    messages: [{
      role: "user",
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
  });
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
  if (!text) throw new EmptyDraftError();
  return text;
}

class EmptyDraftError extends Error {}

/** Turns Anthropic API failures into something an admin can act on. Never includes the key or the message. */
export function describeAiError(err: unknown): { status: number; message: string } {
  if (err instanceof EmptyDraftError) return { status: 502, message: "Claude returned an empty draft. Try again." };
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
