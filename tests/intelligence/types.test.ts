import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EXECUTABLE_TYPES, isExecutable, SUGGESTION_STATUSES, SUGGESTION_TYPES, TYPE_LABELS } from "@/lib/intelligence/types";

/** lib/intelligence/types.ts is imported by client components: it must not pull in any server code. */
const source = readFileSync(new URL("../../lib/intelligence/types.ts", import.meta.url), "utf8");

test("types.ts has no imports at all (so no server module can leak into the client bundle)", () => {
  const imports = source.split("\n").filter((l) => /^\s*import\s|^\s*export\s+[^=]*\sfrom\s|require\(|import\(/.test(l));
  assert.deepEqual(imports, []);
  for (const banned of ["server-only", "@/lib/db", "node:", "\"pg\"", "process.env.ANTHROPIC", "process.env.GOOGLE", "TOKEN_ENCRYPTION"]) assert.ok(!source.includes(banned), banned);
});

test("TYPE_LABELS covers every SuggestionType exactly once, with non-empty labels", () => {
  assert.deepEqual(Object.keys(TYPE_LABELS).sort(), [...SUGGESTION_TYPES].sort());
  for (const t of SUGGESTION_TYPES) assert.ok(TYPE_LABELS[t].trim().length > 0, t);
  assert.equal(new Set(SUGGESTION_TYPES).size, SUGGESTION_TYPES.length);
});

test("executable types are a subset; financial events, progress and documents are display-only", () => {
  for (const t of EXECUTABLE_TYPES) assert.ok((SUGGESTION_TYPES as readonly string[]).includes(t), t);
  for (const t of ["FLAG_FINANCIAL_EVENT", "UPDATE_PROJECT_PROGRESS", "LINK_DOCUMENT"]) assert.equal(isExecutable(t), false, t);
  assert.equal(isExecutable("CREATE_TASK"), true);
  assert.ok(SUGGESTION_STATUSES.includes("PENDING") && SUGGESTION_STATUSES.includes("APPLIED"));
});
