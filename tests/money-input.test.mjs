import { strict as assert } from "node:assert";
import { test } from "node:test";
import { majorToMinor, minorToMajor } from "../lib/money-input.ts";

test("finance inputs use whole currency units without floating point", () => {
  assert.equal(majorToMinor("80000"), "8000000");
  assert.equal(majorToMinor("80000.25"), "8000025");
  assert.equal(minorToMajor("8000000"), "80000.00");
  assert.throws(() => majorToMinor("80000.001"));
});

test("typed amounts become exact minor units; bad ones are refused instead of guessed", async () => {
  const { parseMoneyInput, percentOf } = await import("../lib/money-input.ts");
  assert.equal(parseMoneyInput("95000"), "9500000");
  assert.equal(parseMoneyInput(" 1,250.50 "), "125050");
  assert.equal(parseMoneyInput("0,5"), "50");
  assert.equal(parseMoneyInput("0.1"), "10");
  assert.equal(parseMoneyInput("1234567890123.99"), "123456789012399"); // beyond float precision, still exact
  for (const bad of ["", "abc", "-5", "1.234", "1.2.3", "1e5"]) assert.equal(parseMoneyInput(bad), null, bad);
  assert.equal(percentOf("1", "3"), 33);
  assert.equal(percentOf("200", "100"), 100);
  assert.equal(percentOf("0", "0"), null);
  assert.equal(percentOf("9007199254740993", "9007199254740994"), 99);
});
