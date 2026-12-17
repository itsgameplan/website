import { strict as assert } from "node:assert";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import ts from "typescript";

/** The code in the integration guides is checked against the real SDK, so a guide can't promise something that isn't there. */
const docs = "docs/production-intelligence", dir = mkdtempSync(path.resolve("node_modules/.docs-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("every TypeScript example in the guides compiles against the SDK", () => {
  // packages a client has and Gameplan doesn't: anything goes there. The same for what a page leaves to the reader
  writeFileSync(path.join(dir, "stubs.d.ts"), `declare module "openai" { const C: any; export default C; }\ndeclare module "@google/genai" { export const GoogleGenAI: any; }\ndeclare module "server-only" {}\n`);
  writeFileSync(path.join(dir, "telemetry.ts"), `import { createGameplanTelemetry } from "@gameplan/ai-telemetry"; export const telemetry = createGameplanTelemetry({});`);
  const files = readdirSync(docs).filter((f) => f.endsWith(".md")).flatMap((f) => [...readFileSync(path.join(docs, f), "utf8").matchAll(/```ts\r?\n([\s\S]*?)```/g)].map((m, i) => { const file = path.join(dir, `${f.replace(".md", "")}-${i}.ts`); writeFileSync(file, `${m[1]}\nexport {};\n`); return file; }));
  assert.ok(files.length >= 10, `${files.length} examples found`);
  const program = ts.createProgram([path.join(dir, "stubs.d.ts"), ...files], {
    noEmit: true, strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"], types: ["node"],
    noImplicitAny: false, paths: { "@gameplan/ai-telemetry": [path.resolve("packages/ai-telemetry/src/index.ts")], "@/lib/telemetry": [path.join(dir, "telemetry.ts")] },
  });
  assert.deepEqual(ts.getPreEmitDiagnostics(program).filter((d) => d.file?.fileName.includes(".docs-")).map((d) => `${path.basename(d.file!.fileName)}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`), []);
});
