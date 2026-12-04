import { strict as assert } from "node:assert";
import { test } from "node:test";
import { csvCell } from "../lib/finance-csv.ts";

test("finance CSV escapes quotes and spreadsheet formulas", () => {
  assert.equal(csvCell('Acme "North"'), '"Acme ""North"""');
  for (const value of ["=1+1", "+SUM(A1)", "-2+3", "@SUM(A1)", "\t=1+1", "\r=1+1"]) {
    assert.equal(csvCell(value), `"'${value}"`);
  }
});
