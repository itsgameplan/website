import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/** `npm run intelligence:worker` runs outside Next, where "server-only" does not exist. One import of a server-only file stops every job. */
test("the standalone worker can load every module its jobs use", () => {
  const modules = [...new Set([...readFileSync("lib/intelligence/worker.ts", "utf8").matchAll(/(?:import\(|from )"(@\/lib\/[^"]+)"/g)].map((m) => m[1]))];
  assert.ok(modules.length > 10);
  const code = `const bad=[];for (const m of ${JSON.stringify(modules)}) try { await import(m) } catch (e) { bad.push(m+": "+e.message.split("\\n")[0]) } console.log("BAD"+JSON.stringify(bad));process.exit(0)`;
  const out = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  assert.deepEqual(JSON.parse(out.slice(out.indexOf("BAD") + 3)), []);
});
