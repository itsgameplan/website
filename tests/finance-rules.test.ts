import { strict as assert } from "node:assert";
import { after, before, describe, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addProject, addUser } from "./helpers/seed";
import type { ContractRow } from "@/lib/finance";

/** The finance rules written down in lib/finance.ts, one test each. Clocks are injected, nothing depends on today's date. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let fin: typeof import("@/lib/finance");
before(async () => { db = await installTestDatabase(); fin = await import("@/lib/finance"); await addUser(db.pool, "fin", "FINANCE"); });
after(async () => { await db.db.close(); });

const at = (iso: string) => new Date(iso);
const row = (over: Partial<ContractRow>): ContractRow => ({ value_minor: "0", currency: "EGP", plan: "UPFRONT", instalments: 1, signed_at: null, collected_minor: "0", monthly_minor: "0", subscription_start: null, ...over });
let n = 0;
const newProject = async () => Number(await addProject(db.pool, `fr-${++n}`, `Rules ${n}`, "Client", []));
const q = (text: string, params: unknown[] = []) => db.pool.query(text, params);
const summaryOf = async (id: number) => (await q(`SELECT currency, contract_minor, collected_minor, outstanding_minor, due_minor, overdue_minor, mrr_minor, calculated_at FROM project_financial_summary WHERE project_id=$1`, [id])).rows[0];
const ledger = async (id: number) => Object.fromEntries((await q(`SELECT currency, SUM(delta_minor)::text AS s FROM project_collection_event WHERE project_id=$1 GROUP BY currency ORDER BY currency`, [id])).rows.map((r) => [String(r.currency), String(r.s)]));
const collectedOf = async (id: number) => (await q(`SELECT currency, collected_minor FROM project_contract WHERE project_id=$1`, [id])).rows[0];

/** For every project: events per currency add up to the stored collected amount in the contract's currency, and to zero in any other. */
async function assertLedgerMatches() {
  const { rows } = await q(`SELECT c.project_id, c.currency, COALESCE(c.collected_minor,0)::text AS collected,
      COALESCE((SELECT SUM(e.delta_minor) FROM project_collection_event e WHERE e.project_id=c.project_id AND e.currency=c.currency),0)::text AS booked,
      COALESCE((SELECT SUM(ABS(x.s)) FROM (SELECT SUM(e.delta_minor) AS s FROM project_collection_event e WHERE e.project_id=c.project_id AND e.currency<>c.currency GROUP BY e.currency) x),0)::text AS stray
    FROM project_contract c`);
  for (const r of rows) {
    assert.equal(r.booked, r.collected, `ledger of project ${r.project_id} must equal collected`);
    assert.equal(r.stray, "0", `project ${r.project_id} has money booked in a currency it no longer uses`);
  }
}

describe("schedule", () => {
  test("instalments always add up to the value: remainder on the last part, month ends clamped", () => {
    const s = fin.schedule(row({ value_minor: "10000", plan: "INSTALMENTS", instalments: 3, signed_at: "2026-01-31" }), "2026-01-01");
    assert.deepEqual(s.map((x) => [x.due_on, x.amount_minor]), [["2026-01-31", "3333"], ["2026-02-28", "3333"], ["2026-03-31", "3334"]]);
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let i = 0; i < 300; i++) {
      const value = BigInt(next() % 100_000_000) + BigInt(1), count = (next() % 120) + 1;
      const parts = fin.schedule(row({ value_minor: value.toString(), plan: "INSTALMENTS", instalments: count, signed_at: "2026-01-31" }), "2026-06-01");
      assert.equal(parts.length, count);
      assert.equal(parts.reduce((a, p) => a + BigInt(p.amount_minor), BigInt(0)), value);
      assert.ok(parts.every((p) => BigInt(p.amount_minor) >= BigInt(0)));
    }
    assert.equal(fin.addMonths("2024-01-31", 1), "2024-02-29"); // leap year
    assert.equal(fin.addMonths("2026-12-15", 2), "2027-02-15");
  });

  test("partial payment: collected fills instalments in order and the part-paid one is marked", () => {
    const s = fin.schedule(row({ value_minor: "9000", plan: "INSTALMENTS", instalments: 3, signed_at: "2026-01-10", collected_minor: "4000" }), "2026-04-01");
    assert.deepEqual(s.map((x) => [x.paid_minor, x.state]), [["3000", "paid"], ["1000", "partial"], ["0", "overdue"]]);
  });

  test("due day: due, not overdue; the day after: overdue", () => {
    const c = row({ value_minor: "6000", plan: "INSTALMENTS", instalments: 2, signed_at: "2026-01-15" });
    const onDay = fin.contractTotals(c, "2026-02-15");
    assert.equal(onDay.due, BigInt(6000));
    assert.equal(onDay.overdue, BigInt(3000)); // the first instalment (15 Jan) is late; the second is due today
    assert.equal(fin.schedule(c, "2026-02-15")[1].state, "due");
    const next = fin.contractTotals(c, "2026-02-16");
    assert.equal(next.overdue, BigInt(6000));
    assert.equal(fin.schedule(c, "2026-02-16")[1].state, "overdue");
    const first = fin.contractTotals(row({ value_minor: "500", signed_at: "2026-06-01" }), "2026-06-01");
    assert.deepEqual([first.due, first.overdue], [BigInt(500), BigInt(0)]);
  });

  test("no start date: no due dates, so nothing is due or overdue, whatever today is (it no longer slides)", () => {
    const c = row({ value_minor: "6000", plan: "INSTALMENTS", instalments: 2 });
    for (const today of ["2026-01-01", "2030-06-30"]) {
      const t = fin.contractTotals(c, today);
      assert.deepEqual([t.due, t.overdue, t.remaining], [BigInt(0), BigInt(0), BigInt(6000)]);
      assert.deepEqual(fin.schedule(c, today).map((s) => [s.due_on, s.state]), [[null, "undated"], [null, "undated"]]);
    }
  });

  test("subscription: starts on its start day; a cancelled project earns nothing, a completed one keeps earning", () => {
    const c = row({ monthly_minor: "700", subscription_start: "2026-07-01" });
    assert.equal(fin.contractTotals(c, "2026-06-30").mrr, BigInt(0));
    assert.equal(fin.contractTotals(c, "2026-07-01").mrr, BigInt(700));
    assert.equal(fin.contractTotals(c, "2026-07-01", "CANCELLED").mrr, BigInt(0));
    assert.equal(fin.contractTotals(c, "2026-07-01", "COMPLETED").mrr, BigInt(700));
  });
});

describe("writes keep the ledger honest", () => {
  test("raising and lowering collected posts events (a reversal is a negative one) and the ledger always equals collected", async () => {
    const id = await newProject();
    await fin.saveFinance(id, "fin", { valueMinor: "10000", startDate: "2026-01-01", collectedMinor: "5000" }, at("2026-02-01T10:00:00Z"));
    await fin.saveFinance(id, "fin", { collectedMinor: "2000" }, at("2026-02-01T10:00:00Z"));
    await fin.saveFinance(id, "fin", { collectedMinor: "2000", notes: "no change in money" }, at("2026-02-01T10:00:00Z"));
    assert.deepEqual((await q(`SELECT delta_minor::text AS d FROM project_collection_event WHERE project_id=$1 ORDER BY id`, [id])).rows.map((r) => r.d), ["5000", "-3000"]);
    assert.deepEqual(await ledger(id), { EGP: "2000" });
    assert.equal((await summaryOf(id)).collected_minor, "2000");
    await assertLedgerMatches();
  });

  test("lowering the value below collected is refused unless collected is lowered in the same save", async () => {
    const id = await newProject();
    await fin.saveFinance(id, "fin", { valueMinor: "10000", collectedMinor: "8000" });
    await assert.rejects(fin.saveFinance(id, "fin", { valueMinor: "5000" }), (e: Error) => e instanceof fin.FinanceError && /below the amount already collected/.test(e.message));
    await fin.saveFinance(id, "fin", { valueMinor: "5000", collectedMinor: "5000" });
    assert.deepEqual(await ledger(id), { EGP: "5000" });
    // the legacy case (collected already above the value in an old row) does not block unrelated edits
    await q(`UPDATE project_contract SET value_minor=4000 WHERE project_id=$1`, [id]);
    await fin.saveFinance(id, "fin", { notes: "just a note" });
    assert.equal((await collectedOf(id)).collected_minor, "5000");
  });

  test("changing the currency while money is collected reverses it in the old currency and books it in the new one", async () => {
    const id = await newProject();
    await fin.saveFinance(id, "fin", { valueMinor: "10000", currency: "EGP", collectedMinor: "4000" });
    await fin.saveFinance(id, "fin", { currency: "USD" });
    assert.deepEqual(await ledger(id), { EGP: "0", USD: "4000" });
    assert.deepEqual(await summaryOf(id).then((s) => [s.currency, s.collected_minor]), ["USD", "4000"]);
    await fin.saveFinance(id, "fin", { currency: "EUR", collectedMinor: "1000" }); // currency and amount at once
    assert.deepEqual(await ledger(id), { EGP: "0", EUR: "1000", USD: "0" });
    await fin.saveFinance(id, "fin", { currency: "EGP", collectedMinor: "0" });
    assert.deepEqual(await ledger(id), { EGP: "0", EUR: "0", USD: "0" });
    await assertLedgerMatches();
    const empty = await newProject(); // no money collected: just the currency changes, no events
    await fin.saveFinance(empty, "fin", { valueMinor: "100", currency: "EGP" });
    await fin.saveFinance(empty, "fin", { currency: "USD" });
    assert.deepEqual(await ledger(empty), {});
  });

  test("deleting the contract reverses collected in the contract's currency", async () => {
    const id = await newProject();
    await fin.saveFinance(id, "fin", { valueMinor: "10000", currency: "USD", collectedMinor: "3000", monthlyMinor: "500" });
    await fin.deleteFinancePart(id, "fin", "contract");
    assert.deepEqual(await ledger(id), { USD: "0" });
    assert.equal((await summaryOf(id)).mrr_minor, "500"); // the subscription stays
    await assertLedgerMatches();
  });

  test("concurrent saves apply one after the other and the ledger still matches; a stale editor gets a 409", async () => {
    const id = await newProject();
    await fin.saveFinance(id, "fin", { valueMinor: "10000", collectedMinor: "1000" });
    await Promise.all([3000, 7000, 2000, 9000].map((v) => fin.saveFinance(id, "fin", { collectedMinor: String(v) })));
    await assertLedgerMatches();
    assert.ok(Number((await q(`SELECT count(*)::int AS n FROM project_collection_event WHERE project_id=$1`, [id])).rows[0].n) >= 2);
    const seen = new Date((await fin.getProjectFinance(id)).contract!.updated_at).toISOString();
    await new Promise((r) => setTimeout(r, 5));
    await fin.saveFinance(id, "fin", { collectedMinor: "100", expectedUpdatedAt: seen });
    await assert.rejects(fin.saveFinance(id, "fin", { collectedMinor: "200", expectedUpdatedAt: seen }), (e: Error & { status?: number }) => e instanceof fin.FinanceError && e.status === 409);
    await assertLedgerMatches();
  });

  test("property: after a long random run of edits the ledger equals collected for every project", async () => {
    const ids = [await newProject(), await newProject(), await newProject()];
    let seed = 99;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let i = 0; i < 60; i++) {
      const id = ids[next() % ids.length];
      const c = (await collectedOf(id)) as { currency: string; collected_minor: string } | undefined;
      const value = (next() % 50 + 1) * 1000;
      const body: Record<string, unknown> = { valueMinor: String(value), collectedMinor: String(Math.min(value, (next() % 60) * 1000)) };
      if (next() % 4 === 0) body.currency = ["EGP", "USD", "EUR"][next() % 3];
      if (next() % 6 === 0 && c) await fin.deleteFinancePart(id, "fin", "contract");
      else await fin.saveFinance(id, "fin", body);
    }
    await assertLedgerMatches();
  });
});

describe("summaries and the clock", () => {
  test("summary is rebuilt from the schedule with the injected day; a cancelled project has no monthly income", async () => {
    const id = await newProject();
    await fin.saveFinance(id, "fin", { valueMinor: "9000", plan: "INSTALMENTS", instalments: 3, startDate: "2026-01-15", collectedMinor: "3000", monthlyMinor: "400" }, at("2026-02-20T10:00:00Z"));
    assert.deepEqual(await summaryOf(id).then((s) => [s.due_minor, s.overdue_minor, s.outstanding_minor, s.mrr_minor]), ["6000", "3000", "6000", "400"]);
    await q(`UPDATE project SET status='CANCELLED' WHERE id=$1`, [id]);
    await fin.rebuildFinancialSummary(db.pool as never, id, at("2026-02-20T10:00:00Z"));
    // the summary keeps the contract's figure; every report leaves a cancelled project out, and includes it again when reopened
    const income = async () => (await (await import("@/lib/finance-report")).financeReport({ userId: "fin", admin: true }, { limit: 100 }, at("2026-02-20T10:00:00Z"))).rows.find((r) => String(r.project_id) === String(id))?.mrr_minor;
    await fin.rebuildFinancialSummary(db.pool as never, id, at("2026-02-20T10:00:00Z"));
    assert.equal(await income(), "0");
    await q(`UPDATE project SET status='ACTIVE' WHERE id=$1`, [id]);
    assert.equal(await income(), "400", "no save or daily refresh is needed");
    await q(`UPDATE project SET status='CANCELLED' WHERE id=$1`, [id]);
    assert.equal((await fin.getProjectFinance(id, at("2026-02-20T10:00:00Z"))).totals.mrr, "0");
  });

  test("summaries go stale at midnight in the workspace zone, not in UTC or the database's zone", async () => {
    await fin.refreshStaleSummaries(at("2026-06-09T20:00:00Z")); // settle the other projects of this file first
    const id = await newProject();
    await fin.saveFinance(id, "fin", { valueMinor: "5000", startDate: "2026-06-10" }, at("2026-06-09T20:30:00Z")); // 23:30 on 9 June in Cairo
    assert.deepEqual(await summaryOf(id).then((s) => [s.due_minor, s.overdue_minor]), ["0", "0"]);
    assert.equal(await fin.refreshStaleSummaries(at("2026-06-09T20:50:00Z")), 0); // still 9 June in Cairo
    const rebuilt = await fin.refreshStaleSummaries(at("2026-06-09T21:10:00Z")); // 00:10 on 10 June in Cairo, still 9 June in UTC
    assert.ok(rebuilt >= 1);
    assert.deepEqual(await summaryOf(id).then((s) => [s.due_minor, s.overdue_minor]), ["5000", "0"]); // due today, not overdue
    assert.equal(await fin.refreshStaleSummaries(at("2026-06-09T21:20:00Z")), 0); // nothing left to do
    await fin.refreshStaleSummaries(at("2026-06-10T21:10:00Z")); // next Cairo day
    assert.deepEqual(await summaryOf(id).then((s) => [s.due_minor, s.overdue_minor]), ["5000", "5000"]);
  });

  test("a bulk rebuild is two statements however many projects are stale", async () => {
    const ids = [await newProject(), await newProject(), await newProject(), await newProject()];
    for (const id of ids) await fin.saveFinance(id, "fin", { valueMinor: "1000", startDate: "2026-01-01" }, at("2026-01-05T10:00:00Z"));
    const seen: string[] = [];
    const spy = { query: (text: string, params?: unknown[]) => { seen.push(text.trim().split(/\s+/).slice(0, 2).join(" ")); return db.pool.query(text, params); } };
    await fin.rebuildFinancialSummaries(spy as never, ids, at("2026-03-01T10:00:00Z"));
    assert.equal(seen.length, 2);
    assert.ok(ids.every(async (id) => (await summaryOf(id)).overdue_minor === "1000"));
    for (const id of ids) assert.equal((await summaryOf(id)).overdue_minor, "1000");
  });
});

test("the first save of a contract and a delete also refuse to overwrite someone else's change", async () => {
  const id = await newProject();
  await fin.saveFinance(id, "fin", { valueMinor: "1000", currency: "EGP", expectedUpdatedAt: null });
  await assert.rejects(fin.saveFinance(id, "fin", { valueMinor: "2000", currency: "EGP", expectedUpdatedAt: null }), /changed by someone else/);
  const seen = (await fin.getProjectFinance(id)).contract!.updated_at;
  await fin.saveFinance(id, "fin", { collectedMinor: "500" });
  await assert.rejects(fin.deleteFinancePart(id, "fin", "contract", new Date(), seen), /changed by someone else/);
  await fin.deleteFinancePart(id, "fin", "contract", new Date(), (await fin.getProjectFinance(id)).contract!.updated_at);
  assert.equal((await fin.getProjectFinance(id)).contract!.value_minor, "0");
});

test("project activity never carries contract figures or other details to the page", async () => {
  const { DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA } = await import("@/lib/demos-schema");
  await db.db.exec(DEMOS_SCHEMA); await db.db.exec(PROJECT_DEMO_SCHEMA);
  const id = await newProject();
  await fin.saveFinance(id, "fin", { valueMinor: "987654", currency: "EGP" });
  await q(`INSERT INTO project_activity(project_id,action,metadata) VALUES($1,'comment.client_added','{"client":"Nour","body":"private"}')`, [id]);
  const { activity } = await (await import("@/lib/workspace-read")).getProject(String(id));
  assert.ok(activity.some((a) => a.action === "finance.updated"));
  assert.deepEqual(activity.map((a) => a.metadata).filter((m) => Object.keys(m).length), [{ client: "Nour" }]);
  assert.ok(!JSON.stringify(activity).includes("987654"));
});
