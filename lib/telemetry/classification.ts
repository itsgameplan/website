import { isCategory } from "@/packages/ai-telemetry/src/contract";

/**
 * Whether a project's own product uses AI, and how much there is to it. About what the client gets, never about the AI
 * Gameplan used to plan, build or manage the project. Safe in the browser: no database access.
 */
export const COMPLEXITIES = ["LOW", "MEDIUM", "HIGH", "COMPLEX"] as const;
export type Complexity = (typeof COMPLEXITIES)[number];
export const COMPLEXITY_INFO: Record<Complexity, { label: string; hint: string }> = {
  LOW: { label: "Low", hint: "Simple, bounded steps: writing text, sorting, summarising, help with content." },
  MEDIUM: { label: "Medium", hint: "Looks things up in approved documents, gives structured answers or uses a few tools." },
  HIGH: { label: "High", hint: "Reasons in several steps, works with other systems, or uses AI several times per request." },
  COMPLEX: { label: "Complex", hint: "Several agents working together, wide automation, or work that runs long or on its own." },
};
export const AI_STATUSES = ["PLANNED", "LIVE", "PAUSED", "ENDED"] as const;
export type AiStatus = (typeof AI_STATUSES)[number];
export const AI_STATUS_LABELS: Record<AiStatus, string> = { PLANNED: "Planned", LIVE: "Live", PAUSED: "Paused", ENDED: "Ended" };
export const MONITORING_LABELS = { ACTIVE: "On", PAUSED: "Paused", ENDED: "Ended" } as const;
export const SERVICE_LABELS = { PLANNED: "Planned", RUNNING: "Running", STOPPED: "Stopped" } as const;
export const ENVIRONMENT_LABELS = { PRODUCTION: "Production", STAGING: "Staging", DEVELOPMENT: "Development" } as const;

/** Starting points for a project's list of intents; every project can change its own. "other" always works and is not listed. */
export const INTENT_SETS = [
  { id: "support", label: "Customer support", intents: ["product_question", "technical_question", "create_ticket", "track_ticket", "request_engineer", "human_handoff"] },
  { id: "clinic", label: "Clinic", intents: ["procedure_information", "doctor_search", "price_enquiry", "appointment_request", "follow_up"] },
  { id: "enterprise", label: "Documents and reports", intents: ["document_search", "generate_report", "process_request", "summarize_information"] },
] as const;
export const MAX_CATEGORIES = 100;
export const RETENTION = { min: 60, max: 730, standard: 180 } as const;

/** Names typed one per line or separated by commas, tidied ("Price enquiry" becomes price_enquiry). `bad` = can't be used. */
export function parseCategories(text: string): { codes: string[]; bad: string[] } {
  const codes = new Set<string>(), bad: string[] = [];
  for (const part of text.split(/[\n,]/)) {
    const code = part.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!code || code === "other") continue;
    if (isCategory(code) && code !== "unlisted") codes.add(code); else bad.push(part.trim());
  }
  return { codes: [...codes], bad };
}
