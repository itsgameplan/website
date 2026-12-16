import type { AppRole } from "@/lib/permissions";

/**
 * The role ladder. Owners and admins have full access to every feature; what separates the ranks is who may
 * manage whom in Settings → Members:
 *  - you can change, reset or remove only people strictly below you (an admin can't touch an owner or another admin);
 *  - you can hand out only roles below your own, except that an owner can make another owner.
 * Plain module (no server imports) so the Settings screen shows exactly what the server allows.
 */
export const ROLE_RANK: Record<AppRole, number> = { OWNER: 5, ADMIN: 4, PROJECT_MANAGER: 3, FINANCE: 2, SALES: 2, MEMBER: 1 };

/** Roles that can be a project's manager. */
export const MANAGER_ROLES: readonly string[] = ["OWNER", "ADMIN", "PROJECT_MANAGER"];

export const isAdminRole = (role: AppRole) => role === "OWNER" || role === "ADMIN";

/** Can someone with `actor`'s role change, reset or remove a member who has `target`'s role? */
export const canManageRole = (actor: AppRole, target: AppRole) => isAdminRole(actor) && ROLE_RANK[target] < ROLE_RANK[actor];

/** Can `actor` give someone the role `role` (when adding them or changing their role)? */
export const canAssignRole = (actor: AppRole, role: AppRole) => isAdminRole(actor) && (actor === "OWNER" || ROLE_RANK[role] < ROLE_RANK[actor]);
