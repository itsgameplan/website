/** A problem the person importing a plan can act on. `details` lists several (validation), `importId` points at an existing import. */
export class PlanError extends Error {
  constructor(message: string, public status = 400, public extra: { details?: string[]; importId?: string } = {}) { super(message); }
}
