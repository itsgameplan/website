/**
 * The project lifecycle, in one place. Plain module (no server imports), so the screens offer exactly the moves the
 * server accepts.
 *
 * A project has several separate states, and changing one never changes another:
 *  - delivery status (here, project.status): where the work stands
 *  - ongoing service (here, project.service_status): hosting or maintenance, which often outlives the delivery
 *  - task progress: lib/progress.ts
 *  - money: lib/finance.ts
 *  - contract: contractState below, from the contract row
 *  - deployment: deploymentState below, from the links (until Wave 3 records real deployments)
 *  - archived: project.archived, a separate action that hides the project and keeps everything
 */
export const DELIVERY_STATUSES = ["PLANNED", "ACTIVE", "REVIEW", "ON_HOLD", "COMPLETED", "CANCELLED"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export const SERVICE_STATUSES = ["NONE", "ACTIVE", "ENDED"] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

/** Where a project can go from each status. Finished work is reopened before anything else happens to it. */
const NEXT: Record<DeliveryStatus, readonly DeliveryStatus[]> = {
  PLANNED: ["ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"],
  ACTIVE: ["PLANNED", "REVIEW", "ON_HOLD", "COMPLETED", "CANCELLED"],
  REVIEW: ["ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"],
  ON_HOLD: ["PLANNED", "ACTIVE", "REVIEW", "CANCELLED"],
  COMPLETED: ["ACTIVE", "REVIEW"],
  CANCELLED: ["PLANNED", "ACTIVE"],
};

export const isDeliveryStatus = (value: unknown): value is DeliveryStatus => typeof value === "string" && (DELIVERY_STATUSES as readonly string[]).includes(value);

/** The statuses a person may choose next. Anyone who can edit the project moves it along; only admins bring back a cancelled one. */
export function nextStatuses(from: string, admin: boolean): readonly DeliveryStatus[] {
  if (!isDeliveryStatus(from) || (from === "CANCELLED" && !admin)) return [];
  return NEXT[from];
}

/** What an AI suggestion may set: never cancelled. Whether the move is possible from here is nextStatuses. */
export const SUGGESTED_STATUSES: readonly string[] = DELIVERY_STATUSES.filter((s) => s !== "CANCELLED");

export type ContractState = "MISSING" | "UNSIGNED" | "NO_DOCUMENT" | "SIGNED";
/** Is the paperwork done? Nothing here is guessed: each missing piece is named. */
export function contractState(c: { value_minor: string | number | bigint; monthly_minor: string | number | bigint; document_id: unknown; signature_date: unknown } | null | undefined): ContractState {
  if (!c || (String(c.value_minor) === "0" && String(c.monthly_minor) === "0" && !c.document_id && !c.signature_date)) return "MISSING";
  if (!c.signature_date) return "UNSIGNED";
  return c.document_id ? "SIGNED" : "NO_DOCUMENT";
}

/** LIVE = it has a production link, STAGING = only a staging link. */
export const deploymentState = (p: { staging_url: string | null; production_url: string | null }) => (p.production_url ? "LIVE" : p.staging_url ? "STAGING" : "NONE") as "LIVE" | "STAGING" | "NONE";
