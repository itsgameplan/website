import { strict as assert } from "node:assert";
import { test } from "node:test";
import { concerns, isSort, portfolio } from "@/components/admin/production/rows";
import type { PortfolioRow } from "@/lib/telemetry/reporting";

const P = BigInt("1000000000000"), usd = (n: number) => [{ currency: "USD", pico: String(BigInt(n) * P) }];
type Over = { cost?: { currency: string; pico: string }[] | null; calls?: number; month?: Partial<PortfolioRow["month"]>; state?: PortfolioRow["state"]; silent?: boolean };
const row = (id: string, title: string, o: Over = {}) => ({
  id, title, client: `Client ${id}`, complexity: "LOW", state: o.state ?? "RECEIVING", deployments: { active: 1, total: 1 }, refused: false, lastReceived: null, success: null,
  usage: o.silent ? null : { calls: o.calls ?? 1, tokens: 10, cost: o.cost === undefined ? usd(1) : o.cost }, month: { state: "RECEIVING", calls: 1, unpriced: 0, finance: null, tokenBudget: null, ...o.month },
}) as unknown as PortfolioRow;
const ids = (r: { rows: PortfolioRow[] }) => r.rows.map((x) => x.id).join();

test("unknown amounts come last in both directions, and currencies aren't compared with each other", () => {
  const rows = [row("1", "A", { cost: usd(5) }), row("2", "B", { silent: true }), row("3", "C", { cost: usd(50) }), row("4", "D", { cost: [{ currency: "EUR", pico: String(BigInt(9) * P) }] })];
  assert.equal(ids(portfolio(rows, { sort: "cost" })), "4,1,3,2");
  assert.equal(ids(portfolio(rows, { sort: "cost", desc: true })), "4,3,1,2");
});
test("search looks at project and client, and a page beyond the end is the last page", () => {
  const rows = Array.from({ length: 60 }, (_, i) => row(String(i + 1), `Project ${String(i + 1).padStart(2, "0")}`));
  assert.equal(ids(portfolio(rows, { q: "client project 07" })), "7");
  const last = portfolio(rows, { page: 99 }); assert.deepEqual([last.page, last.pages, last.rows.length], [3, 3, 10]);
  assert.equal(isSort("constructor"), false);
});
test("what needs attention: passed budgets first, nothing for a calm project", () => {
  const view = { budget: String(BigInt(100) * P), used: String(BigInt(120) * P), remaining: String(BigInt(-20) * P), percent: 120.4, level: "EXCEEDED", projected: String(BigInt(200) * P), variance: String(BigInt(100) * P), gap: null };
  const list = concerns(row("1", "A", { state: "STALE", month: { unpriced: 1, finance: { spent: [], projected: null, budget: { minor: "10000", currency: "USD" }, money: view } as never } }));
  assert.equal(list[0].level, 0); assert.match(list[0].text, /120%/); assert.equal(list.length, 3);
  assert.deepEqual(concerns(row("2", "B")), []);
});
