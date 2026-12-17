import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import nextConfig from "../next.config";
import { sameOrigin } from "../lib/projects-http";
import { costMicros, estimateMicros } from "../lib/intelligence/ai/provider";

const ask = (headers: Record<string, string>) => sameOrigin(new Request("http://localhost:10000/api/x", { method: "POST", headers: { host: "www.example.com", ...headers } }));

test("GP-QA-009: a write another site sent is refused even without an Origin header", () => {
  assert.equal(ask({ origin: "https://www.example.com" }), true);
  assert.equal(ask({ origin: "https://evil.example" }), false);
  assert.equal(ask({ "sec-fetch-site": "cross-site" }), false);
  assert.equal(ask({ "sec-fetch-site": "same-site" }), false);
  assert.equal(ask({ "sec-fetch-site": "same-origin" }), true);
  assert.equal(ask({}), true, "scripts and tests without browser headers still work");
});

test("GP-QA-011: private areas can't be framed by other sites; public pages are left alone", async () => {
  const rules = await nextConfig.headers!();
  for (const source of ["/admin", "/admin/:path*", "/api/:path*", "/:lang(en|ar)/client"]) {
    const headers = Object.fromEntries(rules.find((r) => r.source === source)!.headers.map((h) => [h.key, h.value]));
    assert.match(headers["Content-Security-Policy"], /frame-ancestors 'self'/);
    assert.equal(headers["X-Content-Type-Options"], "nosniff");
    assert.ok(headers["X-Robots-Tag"] && headers["Referrer-Policy"] && headers["X-Frame-Options"]);
  }
  assert.ok(rules.every((r) => /admin|api|client/.test(r.source)));
});

test("GP-QA-012: long Haiku 5.5 prompts are recorded and reserved at the dearer rate", () => {
  const usage = (inputTokens: number) => ({ inputTokens, outputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0 });
  assert.equal(costMicros("claude-haiku-5-5", usage(100_000)), 10_500);
  assert.equal(costMicros("claude-haiku-5-5", usage(100_001)), 52_501);
  assert.ok(estimateMicros({ model: "claude-haiku-5-5", text: "x".repeat(600_000), maxOutputTokens: 0 }) > 120_000);
});

test("GP-QA-013: each admin page imports only its own panel", () => {
  for (const [page, own] of [["dashboard", "dashboard-panel"], ["finance", "finance-panel"], ["demos", "demos-panel"], ["projects", "projects-panel"], ["project", "project-detail-panel"], ["messages", "messages-panel"]]) {
    const panels = [...readFileSync(`components/admin/views/${page}.tsx`, "utf8").matchAll(/components\/admin\/([a-z-]+-panel)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(panels)], [own]);
  }
});
