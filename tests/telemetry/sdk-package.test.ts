import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

/** The built package in plain Node, without tsx: the way a client's application runs it. */

const run = promisify(execFile), dir = mkdtempSync(path.join(tmpdir(), "ai-telemetry-")), pkg = path.resolve("packages/ai-telemetry");
const entry = pathToFileURL(path.join(dir, "index.js")).href;
const received: { authorization?: string; events: { eventId: string; type: string }[] }[] = [];
const server = createServer((request, response) => {
  let body = "";
  request.on("data", (part) => { body += part; });
  request.on("end", () => {
    if (request.url === "/redirect/batch") { response.writeHead(307, { location: "/elsewhere" }); response.end(); return; }
    const { events } = JSON.parse(body);
    received.push({ authorization: request.headers.authorization, events });
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ accepted: events.length, duplicates: 0, rejected: 0, results: events.map((e: { eventId: string }, index: number) => ({ index, eventId: e.eventId, status: "accepted" })) }));
  });
});
/** Runs a script in a process of its own; `t` is a client for the server above. */
async function child(options: string, script: string) {
  const { port } = server.address() as { port: number };
  const code = `import { createGameplanTelemetry, fromOpenAI } from ${JSON.stringify(entry)};
    const t = createGameplanTelemetry({ endpoint: "http://127.0.0.1:${port}/api/telemetry/v1", apiKey: "test-key", onError: (p) => console.error(p), ${options} });
    const call = { provider: "openai", model: "gpt-5", tokens: { input: 1, output: 1 }, outcome: "success" };
    ${script}`;
  return run(process.execPath, ["--input-type=module", "-e", code], { timeout: 20_000 });
}

before(async () => {
  await run(process.execPath, [path.resolve("node_modules/typescript/bin/tsc"), "-p", path.join(pkg, "tsconfig.json"), "--outDir", dir]);
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});
after(() => { server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); });

test("serverless: the event has arrived when the awaited call returns, even if the process stops right there", async () => {
  const { stdout, stderr } = await child("", "const r = await t.recordModelCall(call); console.log(r.status); process.exit(0);");
  assert.equal(stdout.trim(), "accepted", stderr);
  assert.equal(received.length, 1);
  assert.equal(received[0].authorization, "Bearer test-key");
  assert.equal(received[0].events.length, 1);
});

test("a redirect is not followed, so the key stays with the host it was meant for", async () => {
  received.length = 0;
  const { port } = server.address() as { port: number };
  const { stdout } = await child(`endpoint: "http://127.0.0.1:${port}/redirect", maxRetries: 0`, "console.log((await t.recordModelCall(call)).status);");
  assert.equal(stdout.trim(), "failed");
  assert.equal(received.length, 0);
});

test("buffered: shutdown before the end sends everything, and the timer doesn't keep the process alive", async () => {
  received.length = 0;
  await child('delivery: "buffered", flushIntervalMs: 600000', "for (let i = 0; i < 3; i++) await t.recordModelCall(call); await t.shutdown();");
  assert.equal(received.flatMap((r) => r.events).length, 3);
  received.length = 0;
  const start = performance.now();
  await child('delivery: "buffered", flushIntervalMs: 600000', "await t.recordModelCall(call);");
  assert.ok(performance.now() - start < 10_000);
  assert.equal(received.length, 0, "without shutdown the event is lost, as the README says");
});
