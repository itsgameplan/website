import { strict as assert } from "node:assert";
import { test } from "node:test";
import { installTestDatabase } from "../helpers/pglite-pool";

test("intelligence schema applies on top of the workspace schema and is re-runnable", async () => {
  const { db } = await installTestDatabase();
  const { INTELLIGENCE_SCHEMA } = await import("@/lib/intelligence/schema");
  await db.exec(INTELLIGENCE_SCHEMA); // second run must be a no-op
  const r = await db.query<{ n: number }>(`SELECT count(*)::int n FROM information_schema.tables WHERE table_name LIKE 'email_%' OR (table_name LIKE 'ai_%' AND table_name NOT IN ('ai_model_price','ai_usage_event','ai_workflow','ai_usage_pending','ai_usage_daily','ai_activity_daily','ai_cost_reconciliation','ai_call_detail_daily','ai_session_day','ai_alert')) OR table_name LIKE 'intelligence_%' OR table_name IN ('project_contact','project_matching_rule','project_email_link','gmail_push_event')`);
  assert.equal(r.rows[0].n, 19);
  await db.close();
});
