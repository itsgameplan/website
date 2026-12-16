import { ProjectError } from "@/lib/projects";
import { DELIVERY_STATUSES } from "@/lib/project-lifecycle";

/**
 * Small helpers for the admin read side (lib/workspace-read.ts, lib/finance-report.ts): who may see which
 * projects, and parameter numbering. These queries use the shared pg pool directly so they cost one statement
 * where Prisma needs several per relation, and so the tests can run them on an in-process Postgres.
 */

export const STATUSES = DELIVERY_STATUSES;
/** Statuses whose work no longer counts as open: tasks and milestones of such projects are left out of "due" lists. */
export const CLOSED_STATUSES: readonly string[] = ["COMPLETED", "CANCELLED"];
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Bad filter input becomes a 400 through the routes' ProjectError handling. */
export class QueryError extends ProjectError {}

/** What the read side needs to know about the signed-in user. */
export type Scope = { userId: string; admin: boolean };

/** Collects bind values and hands out $1, $2, ... in order. */
export class Params {
  readonly values: unknown[] = [];
  add(value: unknown) { this.values.push(value); return `$${this.values.length}`; }
}

/** Projects the user may see: every non-archived one for admins, otherwise only those they are a member of. */
export function visibleSql(scope: Scope, params: Params, alias = "p") {
  return scope.admin
    ? `${alias}.archived = false`
    : `${alias}.archived = false AND EXISTS (SELECT 1 FROM project_member vm WHERE vm.project_id = ${alias}.id AND vm.user_id = ${params.add(scope.userId)})`;
}

/**
 * The one definition of "overdue project": due before today (workspace calendar day) and not finished.
 * The dashboard tile and the list filter `?overdue=1` both use it, so their numbers are the same number.
 */
export function overdueSql(params: Params, today: string, alias = "p") {
  return `(${alias}.due_date < ${params.add(today)}::date AND ${alias}.status <> ALL(${params.add([...CLOSED_STATUSES])}::text[]))`;
}

export const validDay = (d: string) => DATE_PATTERN.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
