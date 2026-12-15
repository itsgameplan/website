import { strict as assert } from "node:assert";
import { test } from "node:test";
import { csvCell } from "../lib/finance-csv.ts";

test("finance CSV escapes quotes and spreadsheet formulas", () => {
  assert.equal(csvCell('Acme "North"'), '"Acme ""North"""');
  for (const value of ["=1+1", "+SUM(A1)", "-2+3", "@SUM(A1)", "\t=1+1", "\r=1+1"]) {
    assert.equal(csvCell(value), `"'${value}"`);
  }
});

test("amounts are bare integers (a negative one stays a number); anything else is quoted and guarded", async () => {
  const { csvAmount, financeCsvLine, FINANCE_CSV_HEADER } = await import("../lib/finance-csv.ts");
  assert.equal(csvAmount("-5"), "-5");
  assert.equal(csvAmount("9007199254740993"), "9007199254740993"); // no float round trip: stays a string of digits
  assert.equal(csvAmount("-5+2"), `"'-5+2"`);
  assert.equal(csvAmount("=1"), `"'=1"`);
  assert.equal(FINANCE_CSV_HEADER.split(",")[4], "currency");
  assert.equal(financeCsvLine({ project_id: "3", title: "=x", client_name: " +y", status: "ACTIVE", currency: "USD", contract_minor: "100", collected_minor: "0", outstanding_minor: "100", due_minor: "0", overdue_minor: "0", mrr_minor: "0" }),
    `3,"'=x","' +y","ACTIVE","USD",100,0,100,0,0,0`);
});
