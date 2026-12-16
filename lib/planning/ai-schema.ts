import { z } from "zod";

/** What the planning model returns. Smaller than the stored plan: keys, revision and source list are the server's business. */
const list = z.array(z.string());
export const AiPlanSchema = z.object({
  enoughInformation: z.boolean().describe("false when the document does not describe a project to plan; then return empty milestones and tasks"),
  objective: z.string(),
  approvedScope: list, excludedScope: list,
  deliverables: z.array(z.object({ key: z.string(), title: z.string(), taskKeys: list, sourceRefs: list })),
  milestones: z.array(z.object({ key: z.string(), title: z.string(), description: z.string(), objective: z.string(), dueDate: z.string().nullable(), acceptanceCriteria: list, sourceRefs: list })),
  tasks: z.array(z.object({
    key: z.string(), milestoneKey: z.string(), title: z.string(), description: z.string(), priority: z.enum(["LOW", "NORMAL", "HIGH"]), weight: z.number().int(),
    ownerRole: z.string().nullable(), dueAt: z.string().nullable(), dependsOn: list, acceptanceCriteria: list, sourceRefs: list, basis: z.enum(["EXPLICIT", "IMPLIED", "ASSUMPTION"]),
  })),
  openQuestions: z.array(z.object({ question: z.string(), relatesTo: list })),
  conflicts: z.array(z.object({ description: z.string(), relatesTo: list })),
  productAi: z.object({ enabled: z.boolean(), complexity: z.enum(["LOW", "MEDIUM", "HIGH", "COMPLEX"]).nullable(), reason: z.string().nullable(), intents: list }),
});
export type AiPlan = z.infer<typeof AiPlanSchema>;

/** Notes taken from one part of a document that is too long to plan from in one go. */
export const NotesSchema = z.object({
  notes: z.array(z.object({ section: z.string(), kind: z.enum(["OBJECTIVE", "DELIVERABLE", "REQUIREMENT", "TECHNICAL", "CONSTRAINT", "EXCLUSION", "DEADLINE", "PHASE", "QUESTION"]), text: z.string() })),
});
export type Notes = z.infer<typeof NotesSchema>;
