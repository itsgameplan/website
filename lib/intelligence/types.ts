/** Shared enums for Project Intelligence. Client-safe: no server imports. */

export const SUGGESTION_TYPES = [
  "CREATE_TASK", "UPDATE_TASK", "CHANGE_TASK_STATUS", "ASSIGN_TASK", "CHANGE_TASK_DEADLINE",
  "CHANGE_PROJECT_STATUS", "UPDATE_PROJECT_PROGRESS", "UPDATE_MILESTONE", "CHANGE_PROJECT_DEADLINE",
  "ADD_PROJECT_NOTE", "RECORD_CLIENT_DECISION", "RECORD_APPROVAL", "ADD_PROJECT_RISK", "ADD_BLOCKER",
  "CREATE_FOLLOW_UP", "FLAG_SCOPE_CHANGE", "FLAG_FINANCIAL_EVENT", "LINK_DOCUMENT",
  "LINK_TO_TASK", "REVIEW_TASK",
] as const;
export type SuggestionType = (typeof SUGGESTION_TYPES)[number];

/**
 * Types that can be applied through an existing project service. Everything else is display-only:
 * a human can acknowledge it (status APPLIED with no mutation) but nothing in the project changes.
 *  - UPDATE_PROJECT_PROGRESS: progress is derived from task weights, there is nothing to write.
 *  - FLAG_FINANCIAL_EVENT: finance is never changed from email (no payments, prices, invoices).
 *  - REVIEW_TASK: the client withdrew or changed a request; what happens to the task is a person's decision.
 *  - LINK_DOCUMENT: attachment import needs its own eligibility review (see DECISION_LOG D-014).
 */
export const EXECUTABLE_TYPES: readonly SuggestionType[] = [
  "CREATE_TASK", "UPDATE_TASK", "CHANGE_TASK_STATUS", "ASSIGN_TASK", "CHANGE_TASK_DEADLINE",
  "CHANGE_PROJECT_STATUS", "UPDATE_MILESTONE", "CHANGE_PROJECT_DEADLINE",
  "ADD_PROJECT_NOTE", "RECORD_CLIENT_DECISION", "RECORD_APPROVAL", "ADD_PROJECT_RISK", "ADD_BLOCKER",
  "CREATE_FOLLOW_UP", "FLAG_SCOPE_CHANGE", "LINK_TO_TASK",
];
export const isExecutable = (t: string) => (EXECUTABLE_TYPES as readonly string[]).includes(t);

export const SUGGESTION_STATUSES = ["PENDING", "APPROVED", "REJECTED", "DISMISSED", "SUPERSEDED", "EXPIRED", "EXECUTING", "APPLIED", "FAILED"] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

export const EMAIL_CATEGORIES = [
  "REQUEST", "TASK", "APPROVAL", "REJECTION", "SCOPE_CHANGE", "DEADLINE_CHANGE", "MILESTONE_CHANGE", "BLOCKER",
  "COMPLAINT", "RISK", "FINANCIAL", "PAYMENT_CLAIM", "CONTRACTUAL", "FOLLOW_UP", "STATUS_UPDATE", "INTERNAL", "IRRELEVANT",
] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

/** How a statement in an email should be treated. "Ideally by Friday" is a PREFERENCE, not an agreed deadline. */
export const STATEMENT_KINDS = ["FACT", "REQUEST", "PROPOSAL", "PREFERENCE", "COMMITMENT", "INTERNAL_DISCUSSION", "INFERENCE", "UNVERIFIED_CLAIM", "CONTRADICTION"] as const;
export type StatementKind = (typeof STATEMENT_KINDS)[number];

export const PRIVACY_TIERS = ["PRIVATE", "PERSONAL_PROCESSING", "SHARING_AUTHORIZED", "PROJECT_SHARED", "RESTRICTED_FINANCIAL"] as const;
export type PrivacyTier = (typeof PRIVACY_TIERS)[number];

export const MATCH_THRESHOLDS = {
  /** at/above: may auto-associate, but only with deterministic evidence AND an explicit sharing rule */
  auto: Number(process.env.INTELLIGENCE_MATCH_AUTO_THRESHOLD) || 90,
  /** at/above: offered to the mailbox owner for confirmation; below: stays unassigned */
  suggest: Number(process.env.INTELLIGENCE_MATCH_SUGGEST_THRESHOLD) || 65,
};

export const TYPE_LABELS: Record<SuggestionType, string> = {
  CREATE_TASK: "Create task", UPDATE_TASK: "Update task", CHANGE_TASK_STATUS: "Change task status", ASSIGN_TASK: "Assign task",
  CHANGE_TASK_DEADLINE: "Change task deadline", CHANGE_PROJECT_STATUS: "Change project status", UPDATE_PROJECT_PROGRESS: "Project progress",
  UPDATE_MILESTONE: "Update milestone", CHANGE_PROJECT_DEADLINE: "Change project deadline", ADD_PROJECT_NOTE: "Add project note",
  RECORD_CLIENT_DECISION: "Record client decision", RECORD_APPROVAL: "Record approval", ADD_PROJECT_RISK: "Add risk", ADD_BLOCKER: "Add blocker",
  CREATE_FOLLOW_UP: "Follow up", FLAG_SCOPE_CHANGE: "Scope change", FLAG_FINANCIAL_EVENT: "Financial event", LINK_DOCUMENT: "Link document",
  LINK_TO_TASK: "About an existing task", REVIEW_TASK: "Review a task",
};

/** What one request in a message is about. Finer than EMAIL_CATEGORIES, which describe the whole conversation. */
export const INTENTS = [
  "NEW_REQUIREMENT", "CHANGE_REQUEST", "BUG_REPORT", "CLIENT_CONCERN", "PERFORMANCE_ISSUE", "TECHNICAL_QUESTION", "CLARIFICATION", "FEEDBACK", "DECISION", "APPROVAL",
  "REJECTION", "FOLLOW_UP", "DEADLINE_REQUEST", "PAYMENT_INFORMATION", "SCOPE_CHANGE", "RISK", "STATUS_UPDATE", "ACKNOWLEDGEMENT", "GENERAL_DISCUSSION",
] as const;
export type Intent = (typeof INTENTS)[number];

export const SCOPES = ["IN_SCOPE", "POTENTIAL_SCOPE_CHANGE", "OUT_OF_SCOPE", "UNCERTAIN"] as const;
export type Scope = (typeof SCOPES)[number];
export const SCOPE_LABELS: Record<Scope, string> = { IN_SCOPE: "In the approved scope", POTENTIAL_SCOPE_CHANGE: "May change the scope", OUT_OF_SCOPE: "Outside the approved scope", UNCERTAIN: "Scope not clear" };

export type SenderCategory = "CLIENT" | "TEAM" | "OTHER";
export const SOURCE_TYPES = ["EMAIL", "PORTAL", "DISCUSSION", "ENQUIRY"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
/** Safe to show to anyone on the project: says where a message came from, never what it said. */
export const SOURCE_LABELS: Record<SourceType, string> = { EMAIL: "an email shared with the project", PORTAL: "a message in the client portal", DISCUSSION: "the project discussion", ENQUIRY: "a website message" };

export const AUTOMATION_MODES = ["DISABLED", "REVIEW_ONLY", "AUTO_CREATE_SAFE_TASKS"] as const;
export type AutomationMode = (typeof AUTOMATION_MODES)[number];

/** Why an item waits for a person, in words. */
export const REVIEW_REASONS = {
  NEEDS_DECISION: "This kind of change always needs a decision.", REVIEW_MODE: "This project is set to review everything.", AUTO_SWITCHED_OFF: "Automatic tasks are switched off for the whole workspace.",
  PROJECT_NOT_ACTIVE: "The project is not being worked on right now.", SEVERAL_PROJECTS: "The conversation belongs to several projects.", BEFORE_ACTIVATION: "Written before automatic tasks were switched on.",
  FROM_TEAM: "Written by the team, not the client.", UNKNOWN_SENDER: "The sender is not a known contact of this project.", SUSPICIOUS: "The message looks like an attempt to instruct the AI.",
  MONEY: "Mentions money.", CONTRACT: "Touches the contract.", CONFLICTING: "The message contradicts itself or earlier messages.", UNSURE: "The AI is not sure enough.",
  OUT_OF_SCOPE: "Outside the approved plan.", SCOPE_CHANGE: "May go beyond the approved plan.", NO_APPROVED_PLAN: "The project has no approved plan to check the scope against.", SCOPE_UNCLEAR: "No part of the approved plan clearly covers it.",
  UNCLEAR: "Too vague to start work on.", REPORTED_AGAIN: "Similar work was finished earlier; this may be the same problem again.", POSSIBLE_DUPLICATE: "There may already be a task for this.", DAILY_LIMIT: "The daily limit for automatic tasks was reached.",
} as const;
export type ReviewReason = keyof typeof REVIEW_REASONS;

/** Fields a human may change before approving (shared by the API validation and the edit form). */
export const EDITABLE: Partial<Record<SuggestionType, string[]>> = {
  CREATE_TASK: ["title", "description", "dueAt", "assigneeId", "milestoneId", "priority", "weight"], CREATE_FOLLOW_UP: ["title", "description", "dueAt", "assigneeId"],
  UPDATE_TASK: ["title", "description"], CHANGE_TASK_STATUS: ["status"], ASSIGN_TASK: ["assigneeId"], CHANGE_TASK_DEADLINE: ["dueAt"],
  CHANGE_PROJECT_STATUS: ["status"], CHANGE_PROJECT_DEADLINE: ["dueDate"], UPDATE_MILESTONE: ["dueDate", "title"],
  ADD_PROJECT_NOTE: ["note"], RECORD_CLIENT_DECISION: ["note"], RECORD_APPROVAL: ["note"], ADD_PROJECT_RISK: ["note"], FLAG_SCOPE_CHANGE: ["note", "addTask", "title", "weight"], ADD_BLOCKER: ["note"],
};
