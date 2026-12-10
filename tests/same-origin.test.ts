import { test } from "node:test";
import assert from "node:assert/strict";
import { sameOrigin } from "../lib/projects-http";

const req = (headers: Record<string, string>) => new Request("http://localhost:10000/api/admin/projects", { method: "POST", headers });

test("accepts the public origin behind a proxy whose internal URL is localhost", () => {
  assert.equal(sameOrigin(req({ origin: "https://itsgameplan.com", "x-forwarded-host": "itsgameplan.com", host: "localhost:10000" })), true);
  assert.equal(sameOrigin(req({ origin: "https://itsgameplan.com", host: "itsgameplan.com" })), true);
});

test("rejects a cross-site origin", () => {
  assert.equal(sameOrigin(req({ origin: "https://evil.example", "x-forwarded-host": "itsgameplan.com" })), false);
  assert.equal(sameOrigin(req({ origin: "not a url", host: "itsgameplan.com" })), false);
});

test("still works locally", () => {
  assert.equal(sameOrigin(req({ origin: "http://localhost:10000" })), true);
});
