import { z } from "zod";
import { EMAIL_CATEGORIES, INTENTS, STATEMENT_KINDS, SUGGESTION_TYPES } from "@/lib/intelligence/types";

/**
 * The single structured output of one thread analysis. Claude never sees database ids: it refers to
 * context items by short refs (P, T3, M2, U1, E4) that the server maps back after validation.
 * Every field is required (nullable instead of optional) so the schema works with structured outputs.
 */
export const PROMPT_VERSION = "pi-analysis-2026-12-16.1";

export const EvidenceSchema = z.object({
  messageRef: z.string().describe("ref of the message the quote comes from, e.g. E2; at least one quote must come from a message marked new"),
  quote: z.string().describe("verbatim excerpt, at most 300 characters, copied exactly from that message, in its original language"),
});

export const SuggestionSchema = z.object({
  type: z.enum(SUGGESTION_TYPES),
  title: z.string().describe("short imperative title, max 120 characters"),
  description: z.string().describe("what should change and why, max 600 characters; no invented facts"),
  targetTaskRef: z.string().nullable().describe("T-ref of an existing task this applies to, or null"),
  targetMilestoneRef: z.string().nullable().describe("M-ref of an existing milestone this applies to, or null"),
  proposedTitle: z.string().nullable(),
  proposedDescription: z.string().nullable(),
  proposedStatus: z.string().nullable().describe("for task status: TODO|IN_PROGRESS|BLOCKED|DONE; for project status: PLANNED|ACTIVE|ON_HOLD|COMPLETED"),
  proposedDate: z.string().nullable().describe("YYYY-MM-DD only when an explicit date appears in the evidence, else null"),
  dateIsCommitment: z.boolean().describe("true only if both sides agreed to the date; a client wish or 'ideally' is false"),
  proposedAssigneeRef: z.string().nullable().describe("U-ref only when the email explicitly names who should do it, else null"),
  evidence: z.array(EvidenceSchema),
  reasoning: z.string().describe("one or two sentences: which statement kinds support this (fact, request, preference...)"),
  confidence: z.number().describe("0 to 1"),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
  risk: z.enum(["LOW", "MEDIUM", "HIGH"]),
  contradictions: z.array(z.string()),
  scopeImpact: z.enum(["NONE", "IN_SCOPE", "POSSIBLY_OUT_OF_SCOPE", "OUT_OF_SCOPE", "UNKNOWN"]),
  financialImpact: z.enum(["NONE", "POSSIBLE", "YES", "UNKNOWN"]),
  intent: z.enum(INTENTS).describe("what this one item is about"),
  scopeRefs: z.array(z.string()).describe("S-refs of the approved scope that cover this work, or X-refs of the exclusion it falls under; empty when none does"),
  match: z.enum(["NONE", "POSSIBLE", "SAME"]).describe("SAME: an existing task already covers exactly this; POSSIBLE: one might; NONE: checked, none does"),
  similarTaskRef: z.string().nullable().describe("T-ref of that task when match is SAME or POSSIBLE"),
  clear: z.boolean().describe("true when a developer or designer could start from this without asking the client anything"),
  weight: z.number().nullable().describe("effort of new work: 1 very small, 2 small, 3 standard, 5 large, 8 very large, 13 major; null when not new work"),
  acceptanceCriteria: z.array(z.string()).describe("for new work: 1 to 5 checks that show it is done, only from what was asked; else empty"),
  commercialNote: z.string().nullable().describe("commercial consequence to review (e.g. may need a change order); never an invented amount"),
});

export const ThreadAnalysisSchema = z.object({
  relevant: z.boolean().describe("false for newsletters, automated mail, personal or unrelated mail"),
  categories: z.array(z.enum(EMAIL_CATEGORIES)),
  summary: z.string().describe("neutral 1-3 sentence summary of the thread for the project team"),
  statements: z.array(z.object({ kind: z.enum(STATEMENT_KINDS), text: z.string(), messageRef: z.string() })),
  suggestions: z.array(SuggestionSchema),
  safetyFlags: z.array(z.enum(["PROMPT_INJECTION", "IMPERSONATION", "SUSPICIOUS_REQUEST", "SENSITIVE_PERSONAL_DATA"])),
  escalate: z.boolean().describe("true when the thread is contractual, financial, contradictory or ambiguous enough to need the careful model"),
});

export type ThreadAnalysis = z.infer<typeof ThreadAnalysisSchema>;
export type AiSuggestion = z.infer<typeof SuggestionSchema>;
