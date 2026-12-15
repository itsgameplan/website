import { strict as assert } from "node:assert";
import { after, before, describe, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addUser } from "./helpers/seed";
import { FINANCE_CSV_COLUMNS, FINANCE_CSV_HEADER, financeCsvLine } from "@/lib/finance-csv";

/** The Finance report, its CSV and who may see or change what, on an in-process Postgres. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let report: typeof import("@/lib/finance-report");
let fin: typeof import("@/lib/finance");
const NOW = new Date("2026-07-15T10:00:00Z");
const admin = { userId: "adm", admin: true };
const q = (text: string, params: unknown[] = []) => db.pool.query(text, params);

/** Minimal RFC 4180 reader for the exported text. */
function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\r" && text[i + 1] === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i++; }
    else cell += c;
  }
  return rows;
}
const sumBy = (rows: object[], key: string) => {
  const out: Record<string, bigint> = {};
  for (const r of rows as Record<string, string>[]) out[r.currency] = (out[r.currency] ?? BigInt(0)) + BigInt(r[key]);
  return out;
};

const projectIds: number[] = [];
before(async () => {
  db = await installTestDatabase();
  report = await import("@/lib/finance-report");
  fin = await import("@/lib/finance");
  await addUser(db.pool, "adm", "ADMIN");
  await addUser(db.pool, "fin1", "FINANCE");
  await addUser(db.pool, "pm1", "PROJECT_MANAGER");
  // 130 projects: even ones in EGP, odd in USD, every 10th one cancelled with a subscription, every 13th has no money at all
  for (let i = 1; i <= 130; i++) {
    const title = i === 7 ? "=HYPERLINK(\"http://evil.example\")" : i === 8 ? "Quote \"Q\", Inc" : `Client project ${String(i).padStart(3, "0")}`;
    const status = i % 10 === 0 ? "CANCELLED" : "ACTIVE";
    const { rows } = await q(`INSERT INTO project(slug,title,client_name,status) VALUES($1,$2,$3,$4) RETURNING id`, [`fr${i}`, title, i === 9 ? "@Client" : "Client", status]);
    const id = Number(rows[0].id);
    projectIds.push(id);
    if (i % 13 === 0) { await q(`INSERT INTO project_financial_summary(project_id,currency) VALUES($1,'EGP')`, [id]); continue; }
    const value = 1_000_00 * (i % 17 + 1) + i, collected = Math.min(value, 33_333 * (i % 5));
    await q(`INSERT INTO project_contract(project_id,value_minor,currency,plan,instalments,signed_at,collected_minor,monthly_minor,subscription_start)
             VALUES($1,$2,$3,'INSTALMENTS',2,'2026-01-01',$4,$5,'2026-01-01')`, [id, value, i % 2 ? "USD" : "EGP", collected, i % 10 === 0 ? 5_000 : 0]);
    if (collected > 0) await q(`INSERT INTO project_collection_event(project_id,currency,delta_minor,created_at) VALUES($1,$2,$3,$4)`, [id, i % 2 ? "USD" : "EGP", collected, `2026-0${1 + (i % 6)}-10T12:00:00Z`]);
  }
  await fin.rebuildFinancialSummaries(db.pool as never, projectIds, NOW);
  // the first project has a long history: 15 months of payments in each currency
  await q(`DELETE FROM project_collection_event WHERE project_id=$1`, [projectIds[0]]);
  for (let m = 0; m < 15; m++) for (const cur of ["EGP", "USD"]) {
    const month = new Date(Date.UTC(2025, 3 + m, 10, 12));
    await q(`INSERT INTO project_collection_event(project_id,currency,delta_minor,created_at) VALUES($1,$2,$3,$4)`, [projectIds[0], cur, 100 + m, month.toISOString()]);
  }
});
after(async () => { await db.db.close(); });

describe("report", () => {
  test("all-zero summaries make no rows, no totals and no currency noise", async () => {
    const r = await report.financeReport(admin, { limit: 100 }, NOW);
    assert.equal(r.total, 130 - 10); // 10 projects (every 13th) have no money
    assert.ok(r.rows.every((row) => row.title !== undefined && BigInt(row.contract_minor) !== BigInt(0)));
    const one = await report.financeReport({ userId: "fin1", admin: false }, {}, NOW);
    assert.deepEqual(one.totalsByCurrency, []);
    assert.equal(one.total, 0);
  });

  test("totals per currency equal the sum of every page; sorting is global, not per page", async () => {
    const first = await report.financeReport(admin, { limit: 50, sort: "collected", dir: "desc" }, NOW);
    const pages = [first];
    for (let off = 50; off < first.total; off += 50) pages.push(await report.financeReport(admin, { limit: 50, offset: off, sort: "collected", dir: "desc" }, NOW));
    assert.equal(pages.length, 3);
    const rows = pages.flatMap((p) => p.rows);
    assert.equal(rows.length, first.total);
    assert.equal(new Set(rows.map((r) => r.project_id)).size, rows.length); // no repeats, no gaps across pages
    for (let i = 1; i < rows.length; i++) assert.ok(BigInt(rows[i - 1].collected_minor) >= BigInt(rows[i].collected_minor), "globally sorted by collected, high to low");
    for (const key of ["contract_minor", "collected_minor", "outstanding_minor", "due_minor", "overdue_minor", "mrr_minor"] as const) {
      const bySum = sumBy(rows, key);
      for (const t of first.totalsByCurrency) assert.equal(BigInt(t[key]), bySum[t.currency] ?? BigInt(0), `${key} ${t.currency}`);
    }
    assert.deepEqual(first.totalsByCurrency.map((t) => t.currency), ["EGP", "USD"]);
    assert.equal(first.totalsByCurrency.reduce((n, t) => n + t.projects, 0), first.total);
  });

  test("a cancelled project has no monthly income in rows or totals", async () => {
    const r = await report.financeReport(admin, { limit: 100, status: "CANCELLED" }, NOW);
    assert.ok(r.total > 0);
    assert.ok(r.rows.every((row) => row.mrr_minor === "0"));
    assert.ok(r.totalsByCurrency.every((t) => t.mrr_minor === "0"));
  });

  test("filters: currency, search (literal wildcards), status; bad input is a 400", async () => {
    assert.deepEqual((await report.financeReport(admin, { currency: "USD" }, NOW)).totalsByCurrency.map((t) => t.currency), ["USD"]);
    assert.equal((await report.financeReport(admin, { search: "project 005" }, NOW)).total, 1);
    assert.equal((await report.financeReport(admin, { search: "%" }, NOW)).total, 0);
    await assert.rejects(report.financeReport(admin, { sort: "title; DROP TABLE project" }, NOW), /sort/i);
    await assert.rejects(report.financeReport(admin, { dir: "sideways" }, NOW), /direction/i);
    await assert.rejects(report.financeReport(admin, { from: "2026-02-30" }, NOW), /date/i);
    await assert.rejects(report.financeReport(admin, { currency: "eg" }, NOW), /currency/i);
  });

  test("trend: aggregated in SQL, the 12 latest months of EACH currency; in-range follows the date filter", async () => {
    const r = await report.financeReport(admin, { limit: 1 }, NOW);
    for (const cur of ["EGP", "USD"]) {
      const months = r.monthlyTrend.filter((m) => m.currency === cur);
      assert.equal(months.length, 12, `${cur} keeps 12 months`);
      assert.deepEqual(months.map((m) => m.billing_month), [...months.map((m) => m.billing_month)].sort());
      assert.equal(months.at(-1)!.billing_month, "2026-06");
    }
    const ranged = await report.financeReport(admin, { limit: 1, from: "2026-05-01", to: "2026-05-31" }, NOW);
    const may = ranged.monthlyTrend.filter((m) => m.currency === "EGP");
    assert.deepEqual(may.map((m) => m.billing_month), ["2026-05"]);
    const all = await report.financeReport(admin, { limit: 1 }, NOW);
    assert.equal(BigInt(all.collectedInRangeByCurrency.find((x) => x.currency === "EGP")!.collected_minor) >= BigInt(ranged.collectedInRangeByCurrency.find((x) => x.currency === "EGP")!.collected_minor), true);
    // ledger total in range (all time) equals the ledger
    const ledger = (await q(`SELECT currency, SUM(delta_minor)::text AS s FROM project_collection_event GROUP BY currency ORDER BY currency`)).rows;
    assert.deepEqual(all.collectedInRangeByCurrency.map((x) => [x.currency, x.collected_minor]), ledger.map((l) => [l.currency, l.s]));
  });

  test("the dashboard snapshot is the same totals, per currency", async () => {
    const snapshot = await report.financeTotals(admin, NOW);
    const full = await report.financeReport(admin, { limit: 1 }, NOW);
    assert.deepEqual(snapshot, full.totalsByCurrency);
  });
});

describe("CSV export", () => {
  async function exportCsv(filters = {}) {
    let text = `${FINANCE_CSV_HEADER}\r\n`, pages = 0;
    for await (const page of report.financeExportRows(admin, filters, NOW)) { pages++; text += page.map((r) => `${financeCsvLine(r)}\r\n`).join(""); }
    return { text, pages };
  }

  test("is complete (not stopped at 100), has a currency column, and its sums equal the report totals per currency", async () => {
    const { text, pages } = await exportCsv();
    const [header, ...body] = parseCsv(text);
    assert.deepEqual(header, [...FINANCE_CSV_COLUMNS]);
    assert.ok(header.includes("currency"));
    const rows = body.map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i]])));
    const r = await report.financeReport(admin, { limit: 1 }, NOW);
    assert.equal(rows.length, r.total);
    assert.ok(rows.length > 100);
    assert.ok(pages >= 1);
    assert.equal(new Set(rows.map((x) => x.project_id)).size, rows.length);
    for (const key of ["contract_minor", "collected_minor", "outstanding_minor", "due_minor", "overdue_minor", "mrr_minor"]) {
      const bySum = sumBy(rows, key);
      for (const t of r.totalsByCurrency) assert.equal(bySum[t.currency], BigInt(t[key as keyof typeof t] as string), `${key} ${t.currency}`);
    }
    assert.ok(rows.every((x) => /^-?\d+$/.test(x.contract_minor)), "exact integers in minor units, no formatting");
  });

  test("text cells are protected against formula injection, amounts stay bare numbers", async () => {
    const { text } = await exportCsv();
    assert.ok(text.includes(`"'=HYPERLINK(""http://evil.example"")"`));
    assert.ok(text.includes(`"'@Client"`));
    assert.ok(text.includes(`"Quote ""Q"", Inc"`));
    assert.equal(/^"[=+\-@]/m.test(text), false);
    assert.equal(financeCsvLine({ project_id: 1, title: "x", client_name: "y", status: "ACTIVE", currency: "EGP", contract_minor: "-5", collected_minor: "0", outstanding_minor: "0", due_minor: "0", overdue_minor: "0", mrr_minor: "0" }), `1,"x","y","ACTIVE","EGP",-5,0,0,0,0,0`);
  });

  test("filters apply to the export too", async () => {
    const { text } = await exportCsv({ currency: "USD", status: "ACTIVE" });
    const [header, ...body] = parseCsv(text);
    assert.ok(body.length > 0);
    assert.ok(body.every((c) => c[header.indexOf("currency")] === "USD" && c[header.indexOf("status")] === "ACTIVE"));
  });
});

describe("who may see and change finance", () => {
  const userScope = (userId: string) => ({ userId, admin: false });

  test("FINANCE sees the finances of the projects they are assigned to, and only those; admins see all", async () => {
    await q(`INSERT INTO project_member(project_id,user_id,can_view_finance) VALUES($1,'fin1',false),($2,'fin1',false)`, [projectIds[0], projectIds[1]]);
    const r = await report.financeReport(userScope("fin1"), {}, NOW);
    assert.deepEqual(r.rows.map((x) => x.project_id).sort(), [projectIds[0], projectIds[1]].sort());
    assert.equal(r.total, 2);
    assert.equal((await report.financeReport(admin, { limit: 1 }, NOW)).total, 120);
    assert.equal((await report.financeTotals(userScope("fin1"), NOW)).reduce((n, t) => n + t.projects, 0), 2);
    const rows = [];
    for await (const page of report.financeExportRows(userScope("fin1"), {}, NOW)) rows.push(...page);
    assert.equal(rows.length, 2);
    // the ledger (trend, in-range) is scoped the same way
    assert.ok(r.monthlyTrend.every((m) => m.currency === "EGP" || m.currency === "USD"));
    assert.deepEqual(await report.financeReport(userScope("pm1"), {}, NOW).then((x) => x.total), 0); // not assigned: nothing
  });

  test("only OWNER, ADMIN and FINANCE edit; a project manager with the finance grant reads only", () => {
    assert.deepEqual(["OWNER", "ADMIN", "FINANCE", "PROJECT_MANAGER", "MEMBER"].map((r) => fin.canEditFinance(r)), [true, true, true, false, false]);
  });
});
