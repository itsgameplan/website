/**
 * Runs every example workflow and reports to Gameplan.
 *   npm run build   (in packages/ai-telemetry, once)
 *   GAMEPLAN_TELEMETRY_URL=http://localhost:3000/api/telemetry/v1 GAMEPLAN_TELEMETRY_KEY=... node example/run.mjs
 * Use the key of a staging or development deployment. Prints counts and codes only.
 */
import { createGameplanTelemetry } from "@gameplan/ai-telemetry";
import { createAssistant } from "./app.mjs";

const problems = [], delivered = { accepted: 0, duplicate: 0, rejected: 0, failed: 0, disabled: 0 };
const telemetry = createGameplanTelemetry({
  endpoint: process.env.GAMEPLAN_TELEMETRY_URL, apiKey: process.env.GAMEPLAN_TELEMETRY_KEY,
  delivery: "buffered", flushAt: 1000, maxRetries: 1,
  onError: (problem) => problems.push(problem.code),
  // only for this example: shows what would be sent, so that the same events can be sent twice below
  fetch: async (url, init) => { sent.push(init.body); return fetch(url, init); },
});
const sent = [], app = createAssistant(telemetry, "example-secret-only-for-made-up-users"), private_ = "My name is Jane Roe, jane@example.com, why is my order late?";

await app.support("user-1", private_);
await app.support("user-2", private_);
await app.createTicket("user-1", private_);
await app.search("user-3");
const thrown = await app.providerDown("user-2", private_).then(() => null, (error) => error.status);
await app.handOver("user-3", private_);
const { remaining } = await telemetry.shutdown();

// a network that lost the answer: the same events once more, with the same ids
const again = sent.flatMap((body) => JSON.parse(body).events);
for (const r of await telemetry.send(again)) delivered[r.status]++;

const leaked = sent.some((body) => /Jane|example\.com|order late|Made-up|must never|user-\d/.test(body));
console.log(JSON.stringify({ enabled: telemetry.enabled, events: again.length, remaining, secondDelivery: delivered, providerErrorReachedApp: thrown, privateTextSent: leaked, problems: [...new Set(problems)] }));
