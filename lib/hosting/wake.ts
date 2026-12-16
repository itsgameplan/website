import { pool } from "@/lib/db";

/**
 * Asks the worker to look at demos now. `wake` goes up every time, so a change made while the worker is busy with the
 * same demo is not lost: it sees that the number moved and looks again (lib/hosting/reconcile.ts).
 */
type Db = { query: (sql: string, params?: unknown[]) => Promise<unknown> };
const WAKE = `UPDATE demo_hosting SET wake=wake+1, due_at=now(), failures=0 WHERE`;
export const wakeDemo = (demoId: string | number, db: Db = pool) => db.query(`${WAKE} demo_id=$1 AND state<>'DELETED'`, [demoId]);
export const wakeAll = (db: Db = pool, where = "true", params: unknown[] = []) => db.query(`${WAKE} state<>'DELETED' AND (${where})`, params);
