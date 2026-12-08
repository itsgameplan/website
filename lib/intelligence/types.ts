/** Shared enums for Project Intelligence. Client-safe: no server imports. */

export const SUGGESTION_TYPES = [
  "CREATE_TASK", "UPDATE_TASK", "CHANGE_TASK_STATUS", "ASSIGN_TASK", "CHANGE_TASK_DEADLINE",
  "CHANGE_PROJECT_STATUS", "UPDATE_PROJECT_PROGRESS", "UPDATE_MILESTONE", "CHANGE_PROJECT_DEADLINE",
  "ADD_PROJECT_NOTE", "RECORD_CLIENT_DECISION", "RECORD_APPROVAL", "ADD_PROJECT_RISK", "ADD_BLOCKER",
  "CREATE_FOLLOW_UP", "FLAG_SCOPE_CHANGE", "FLAG_FINANCIAL_EVENT", "LINK_DOCUMENT",
] as const;
export type SuggestionType = (typeof SUGGESTION_TYPES)[number];

/**
 * Types that can be applied through an existing project service. Everything else is display-only:
 * a human can acknowledge it (status APPLIED with no mutation) but nothing in the project changes.
 *  - UPDATE_PROJECT_PROGRESS: progress is derived from task weights, there is nothing to write.
 *  - FLAG_FINANCIAL_EVENT: finance is never changed from email (no payments, prices, invoices).
 *  - LINK_DOCUMENT: attachment import needs its own eligibility review (see DECISION_LOG D-014).
 */
export const EXECUTABLE_TYPES: readonly SuggestionType[] = [
  "CREATE_TASK", "UPDATE_TASK", "CHANGE_TASK_STATUS", "ASSIGN_TASK", "CHANGE_TASK_DEADLINE",
  "CHANGE_PROJECT_STATUS", "UPDATE_MILESTONE", "CHANGE_PROJECT_DEADLINE",
  "ADD_PROJECT_NOTE", "RECORD_CLIENT_DECISION", "RECORD_APPROVAL", "ADD_PROJECT_RISK", "ADD_BLOCKER",
  "CREATE_FOLLOW_UP", "FLAG_SCOPE_CHANGE",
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
};

/** Fields a human may change before approving (shared by the API validation and the edit form). */
export const EDITABLE: Partial<Record<SuggestionType, string[]>> = {
  CREATE_TASK: ["title", "description", "dueAt", "assigneeId", "milestoneId"], CREATE_FOLLOW_UP: ["title", "description", "dueAt", "assigneeId"],
  UPDATE_TASK: ["title", "description"], CHANGE_TASK_STATUS: ["status"], ASSIGN_TASK: ["assigneeId"], CHANGE_TASK_DEADLINE: ["dueAt"],
  CHANGE_PROJECT_STATUS: ["status"], CHANGE_PROJECT_DEADLINE: ["dueDate"], UPDATE_MILESTONE: ["dueDate", "title"],
  ADD_PROJECT_NOTE: ["note"], RECORD_CLIENT_DECISION: ["note"], RECORD_APPROVAL: ["note"], ADD_PROJECT_RISK: ["note"], FLAG_SCOPE_CHANGE: ["note"], ADD_BLOCKER: ["note"],
};
