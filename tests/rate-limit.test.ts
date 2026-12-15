import { strict as assert } from "node:assert";
import { test } from "node:test";
import { failureLimiter } from "@/lib/rate-limit";

const from = (ip: string) => ({ headers: new Headers({ "x-forwarded-for": ip }) });
const WINDOW = 15 * 60_000;

test("wrong passwords block that address for that email, not the client elsewhere, and only for the window", () => {
  const limit = failureLimiter(8, 60, WINDOW);
  for (let i = 0; i < 8; i++) { assert.equal(limit.blocked(from("1.1.1.1"), "Nour@nile.example", i), false); limit.failed(from("1.1.1.1"), "Nour@nile.example", i); }
  assert.equal(limit.blocked(from("1.1.1.1"), "nour@nile.example", 10), true);
  assert.equal(limit.blocked(from("2.2.2.2"), "nour@nile.example", 10), false, "the client signs in from their own address");
  assert.equal(limit.blocked(from("1.1.1.1"), "other@nile.example", 10), false);
  assert.equal(limit.blocked(from("1.1.1.1"), "nour@nile.example", WINDOW + 10), false);
});

test("guessing one password from many addresses still stops", () => {
  const limit = failureLimiter(8, 60, WINDOW);
  for (let i = 0; i < 60; i++) limit.failed(from(`10.0.0.${i}`), "nour@nile.example", i);
  assert.equal(limit.blocked(from("9.9.9.9"), "nour@nile.example", 100), true);
});
