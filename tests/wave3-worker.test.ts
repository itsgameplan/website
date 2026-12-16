import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { enableAll } from "./helpers/seed";
import { installWave3, STATIC, type World } from "./helpers/wave3";

/** Wave 3: demo hosting shares the worker of Project Intelligence. Each runs with the other on, off or broken. */
let w: World;
let worker: typeof import("@/lib/intelligence/worker");
let enqueue: typeof import("@/lib/intelligence/jobs").enqueue;
before(async () => { w = await installWave3(); enableAll(); worker = await import("@/lib/intelligence/worker"); ({ enqueue } = await import("@/lib/intelligence/jobs")); });
after(() => w.close());
const job = async (key: string) => { await enqueue("EXPIRE_SUGGESTIONS", { idempotencyKey: key }); return async () => (await w.rows<{ status: string }>(`SELECT status FROM intelligence_job WHERE idempotency_key=$1`, [key]))[0].status; };
const SECRET = "tick-secret-for-tests-only-0123456789";
const tick = async (secret = SECRET) => { const { POST } = await import("@/app/api/internal/intelligence/tick/route"); return POST(new Request("http://localhost:3000/t", { method: "POST", headers: { authorization: `Bearer ${secret}` } })); };

test("28 intelligence jobs and demos both run in one tick", async () => {
  const id = await w.demo(await w.repo("both", STATIC)), status = await job("both");
  const stats = await worker.runWorker({ maxJobs: 100 });
  assert.equal(await status(), "SUCCEEDED");
  assert.equal((await w.view(id)).label, "Building…");
  assert.ok(stats.processed >= 2 && !("failed" in stats));
  assert.ok(await w.count(`SELECT count(*) FROM intelligence_job WHERE idempotency_key LIKE 'reconcile:%'`) > 0, "recurring work is still scheduled");
});

test("28b with hosting off, intelligence jobs run and no demo is touched", async () => {
  const id = await w.demo(await w.repo("off", STATIC)), before = await w.hosting(id), status = await job("off"), calls = w.fake.log.length;
  process.env.DEMO_HOSTING_ENABLED = "false";
  try { await worker.runWorker({ maxJobs: 100 }); } finally { process.env.DEMO_HOSTING_ENABLED = "true"; }
  assert.deepEqual([await status(), w.fake.log.length], ["SUCCEEDED", calls]);
  assert.deepEqual(await w.hosting(id), before);
});

test("28c with Cloudflare down, intelligence jobs still run", async () => {
  const id = await w.demo(await w.repo("down", STATIC)), status = await job("down");
  w.fake.fail(/cloudflare/, { down: true }, 100);
  await worker.runWorker({ maxJobs: 100 });
  assert.deepEqual([await status(), (await w.view(id)).problem], ["SUCCEEDED", "Cloudflare could not be reached."]);
});

test("28d with intelligence off, demos run and no intelligence job is scheduled; the tick needs its secret", async () => {
  const id = await w.demo(await w.repo("alone", STATIC)), jobs = await w.count(`SELECT count(*) FROM intelligence_job`);
  process.env.INTELLIGENCE_CRON_SECRET = SECRET; process.env.PROJECT_INTELLIGENCE_ENABLED = "false";
  try {
    assert.equal((await tick("wrong")).status, 401);
    assert.equal((await w.hosting(id)).resource_id, null);
    assert.equal((await tick()).status, 200);
    assert.equal((await w.view(id)).label, "Building…");
    assert.equal(await w.count(`SELECT count(*) FROM intelligence_job`), jobs);
    process.env.DEMO_HOSTING_ENABLED = "false";
    // both switches off: only the totals of clients' production telemetry are still looked after, and there is nothing to add up
    assert.equal((await (await tick()).json()).processed, 0);
    assert.equal(await w.count(`SELECT count(*) FROM intelligence_job`), jobs);
  } finally { process.env.PROJECT_INTELLIGENCE_ENABLED = "true"; process.env.DEMO_HOSTING_ENABLED = "true"; delete process.env.INTELLIGENCE_CRON_SECRET; }
});
