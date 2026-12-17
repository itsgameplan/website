import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkConfig } from "../lib/config-check";

const core = { DATABASE_TARGET: "production", DATABASE_URL: "postgres://x", BETTER_AUTH_SECRET: "s".repeat(32), BETTER_AUTH_URL: "https://www.example.com" };

test("required settings are errors, optional features only warnings, and values are never repeated", () => {
  assert.deepEqual(checkConfig(core), { errors: [], warnings: [] });
  assert.equal(checkConfig({}).errors.length, 3);
  assert.equal(checkConfig({ ...core, DATABASE_TARGET: "staging" }).errors.length, 1);
  const r = checkConfig({ ...core, PROJECT_INTELLIGENCE_ENABLED: "true", GMAIL_INTEGRATION_ENABLED: "true", GOOGLE_OAUTH_CLIENT_SECRET: "top-secret", CLAUDE_INTELLIGENCE_ENABLED: "true", DEMO_HOSTING_ENABLED: "true", AWS_REGION: "eu", INTELLIGENCE_CRON_SECRET: "short-secret" });
  assert.equal(r.errors.length, 0);
  assert.equal(r.warnings.length, 5);
  assert.doesNotMatch(r.warnings.join(" "), /top-secret|short-secret/);
});

test("every setting the code reads is in .env.example, and no secret is public", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return f === "generated" || f === "node_modules" ? [] : statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|mjs)$/.test(f) ? [p] : []; });
  const source = ["app", "components", "lib", "scripts"].flatMap(files).map((f) => readFileSync(f, "utf8")).join("\n");
  const used = new Set([...source.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)|\b(?:env|on|usdSetting)\("([A-Z][A-Z0-9_]+)"/g)].map((m) => m[1] ?? m[2]));
  const example = readFileSync(".env.example", "utf8");
  // set by the runtime or by a script for itself
  for (const own of ["NODE_ENV", "NEXT_RUNTIME", "NEXT_PHASE", "DATABASE_USE_DIRECT", "PG_LOG"]) used.delete(own);
  assert.deepEqual([...used].filter((n) => !example.includes(n)), []);
  assert.deepEqual([...used].filter((n) => n.startsWith("NEXT_PUBLIC_")).sort(), ["NEXT_PUBLIC_ADMIN_TIME_ZONE", "NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_WEB3FORMS_KEY"]);
});
