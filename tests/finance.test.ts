import { strict as assert } from "node:assert";
import { after, before, describe, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addProject, addUser } from "./helpers/seed";
import type { ContractRow } from "@/lib/finance";

// the in-memory database must be the app pool before lib/db is first imported
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let fin: typeof import("@/lib/finance");
before(async () => { db = await installTestDatabase(); fin = await import("@/lib/finance"); });
after(async () => { await db.db.close(); });

const row = (over: Partial<ContractRow>): ContractRow => ({
  value_minor: "0", currency: "EGP", plan: "UPFRONT", instalments: 1, signed_at: null, collected_minor: "0", monthly_minor: "0", subscription_start: null, ...over,
});

describe("finance maths", () => {
  test("month steps clamp to the end of shorter months", () => {
    assert.equal(fin.addMonths("2026-01-31", 1), "2026-02-28");
    assert.equal(fin.addMonths("2026-01-15", 12), "2027-01-15");
  });

  test("instalments: equal parts, remainder on the last, collected fills them in order", () => {
    const c = row({ value_minor: "9000000", plan: "INSTALMENTS", instalments: 3, signed_at: "2026-01-15", collected_minor: "2000000" });
    const s = fin.schedule(c, "2026-02-20");
    assert.deepEqual(s.map((x) => [x.due_on, x.amount_minor, x.paid_minor, x.state]), [
      ["2026-01-15", "3000000", "2000000", "partial"],
      ["2026-02-15", "3000000", "0", "overdue"],
      ["2026-03-15", "3000000", "0", "upcoming"],
    ]);
    const t = fin.contractTotals(c, "2026-02-20");
    assert.equal(t.due, BigInt(6000000));
    assert.equal(t.overdue, BigInt(4000000));
    assert.equal(t.remaining, BigInt(7000000));
    assert.deepEqual(fin.schedule(row({ value_minor: "10000", plan: "INSTALMENTS", instalments: 3 }), "2026-01-01").map((x) => x.amount_minor), ["3333", "3333", "3334"]);
  });

  test("upfront is due on its start date; a future subscription is not income yet", () => {
    assert.equal(fin.contractTotals(row({ value_minor: "500", signed_at: "2030-01-01" }), "2026-06-01").due, BigInt(0));
    assert.equal(fin.contractTotals(row({ value_minor: "500", signed_at: "2026-06-01" }), "2026-06-01").due, BigInt(500));
    assert.equal(fin.contractTotals(row({ monthly_minor: "700", subscription_start: "2026-07-01" }), "2026-06-01").mrr, BigInt(0));
    assert.equal(fin.contractTotals(row({ monthly_minor: "700", subscription_start: "2026-05-01" }), "2026-06-01").mrr, BigInt(700));
  });
});

describe("finance writes", () => {
  let projectId: number;
  before(async () => {
    await addUser(db.pool, "fin", "FINANCE");
    projectId = Number(await addProject(db.pool, "fin-2026", "Finance Project", "Client", []));
  });
  const summary = async () => (await db.pool.query(`SELECT contract_minor, collected_minor, outstanding_minor, overdue_minor, mrr_minor FROM project_financial_summary WHERE project_id=$1`, [projectId])).rows[0];
  const events = async () => (await db.pool.query(`SELECT delta_minor FROM project_collection_event WHERE project_id=$1 ORDER BY id`, [projectId])).rows.map((r) => String(r.delta_minor));

  test("saving a contract updates the summary and logs collected changes", async () => {
    const { saveFinance, getProjectFinance } = fin;
    await saveFinance(projectId, "fin", { valueMinor: "9500000", currency: "EGP", plan: "INSTALMENTS", instalments: 2, startDate: "2020-01-01", collectedMinor: "4750000" });
    assert.deepEqual(await summary(), { contract_minor: "9500000", collected_minor: "4750000", outstanding_minor: "4750000", overdue_minor: "4750000", mrr_minor: "0" });
    await saveFinance(projectId, "fin", { collectedMinor: "9500000", monthlyMinor: "300000" });
    assert.deepEqual(await summary(), { contract_minor: "9500000", collected_minor: "9500000", outstanding_minor: "0", overdue_minor: "0", mrr_minor: "300000" });
    assert.deepEqual(await events(), ["4750000", "4750000"]);
    const f = await getProjectFinance(projectId);
    assert.equal(f.contract?.plan, "INSTALMENTS");
    assert.equal(f.schedule.length, 2);
    assert.ok(f.schedule.every((s) => s.state === "paid"));
  });

  test("collected can't exceed the value; the value can't drop below what was collected unless the same save lowers collected too", async () => {
    const { saveFinance, FinanceError } = fin;
    await assert.rejects(saveFinance(projectId, "fin", { collectedMinor: "9500001" }), FinanceError);
    await assert.rejects(saveFinance(projectId, "fin", { valueMinor: "6000000" }), /below the amount already collected/);
    assert.equal((await summary()).collected_minor, "9500000"); // nothing changed
    await saveFinance(projectId, "fin", { valueMinor: "6000000", collectedMinor: "6000000" });
    assert.equal((await summary()).collected_minor, "6000000");
    assert.equal((await events()).at(-1), "-3500000"); // a refund of the difference, in the ledger
  });

  test("bad input is refused", async () => {
    const { saveFinance, FinanceError } = fin;
    await assert.rejects(saveFinance(projectId, "fin", { plan: "WEEKLY" }), FinanceError);
    await assert.rejects(saveFinance(projectId, "fin", { plan: "INSTALMENTS", instalments: 0 }), FinanceError);
    await assert.rejects(saveFinance(projectId, "fin", { valueMinor: "-5" }), FinanceError);
    await assert.rejects(saveFinance(projectId, "fin", { startDate: "2026-02-30" }), FinanceError);
  });

  test("the contract and the subscription can each be deleted on their own", async () => {
    const { deleteFinancePart } = fin;
    await deleteFinancePart(projectId, "fin", "subscription");
    assert.equal((await summary()).mrr_minor, "0");
    assert.equal((await summary()).contract_minor, "6000000");
    await deleteFinancePart(projectId, "fin", "contract");
    assert.deepEqual(await summary(), { contract_minor: "0", collected_minor: "0", outstanding_minor: "0", overdue_minor: "0", mrr_minor: "0" });
    assert.equal((await events()).at(-1), "-6000000");
  });

  test("the schema carries old fees, charges and payments over once", async () => {
    const { pool } = db;
    const old = Number(await addProject(pool, "old-2025", "Old Project", "Client", []));
    const fee = (await pool.query(`INSERT INTO project_fee(project_id,type,label,amount_minor,currency,state,effective_at) VALUES($1,'MONTHLY_RECURRING','Hosting',150000,'USD','ACTIVE','2025-01-01') RETURNING id`, [old])).rows[0].id;
    for (const [due, amount] of [["2025-01-10", 500000], ["2025-02-10", 500000]]) await pool.query(`INSERT INTO project_charge(project_id,label,amount_minor,currency,due_at,status) VALUES($1,'Part',$2,'USD',$3,'DUE')`, [old, amount, due]);
    await pool.query(`INSERT INTO project_charge(project_id,fee_id,label,amount_minor,currency,billing_period,due_at,status) VALUES($1,$2,'Hosting Jan',150000,'USD','2025-01-01','2025-01-01','DUE')`, [old, fee]);
    const charge = (await pool.query(`SELECT id FROM project_charge WHERE project_id=$1 AND fee_id IS NULL ORDER BY due_at LIMIT 1`, [old])).rows[0].id;
    await pool.query(`INSERT INTO project_payment(charge_id,amount_minor,paid_at) VALUES($1,300000,'2025-01-20')`, [charge]);

    const { FINANCE_SCHEMA } = await import("@/lib/finance-schema");
    await db.db.exec(FINANCE_SCHEMA);
    await db.db.exec(FINANCE_SCHEMA); // a second run changes nothing
    const c = (await pool.query(`SELECT value_minor, currency, plan, instalments, collected_minor, monthly_minor FROM project_contract WHERE project_id=$1`, [old])).rows[0];
    assert.deepEqual(c, { value_minor: "1000000", currency: "USD", plan: "INSTALMENTS", instalments: 2, collected_minor: "300000", monthly_minor: "150000" });
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM project_collection_event WHERE project_id=$1`, [old])).rows[0].n, 1);
  });
});
