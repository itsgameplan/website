import { strict as assert } from "node:assert";
import { test } from "node:test";
import { majorToMinor, minorToMajor } from "../lib/money-input.ts";

test("finance inputs use whole currency units without floating point", () => {
  assert.equal(majorToMinor("80000"), "8000000");
  assert.equal(majorToMinor("80000.25"), "8000025");
  assert.equal(minorToMajor("8000000"), "80000.00");
  assert.throws(() => majorToMinor("80000.001"));
});
