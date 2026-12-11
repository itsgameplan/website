import { strict as assert } from "node:assert";
import { after, before, beforeEach, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addUser } from "./helpers/seed";

/** Inbox / Replied on the admin Messages page: listing, automatic and manual moves. Synthetic messages only. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
const inbox = () => import("@/lib/message-inbox");
const ids: number[] = [];

before(async () => {
  db = await installTestDatabase();
  await db.pool.query((await import("@/lib/messages")).MESSAGES_SCHEMA);
  await db.pool.query((await inbox()).MESSAGE_STATUS_SCHEMA);
  await addUser(db.pool, "ada", "ADMIN", "Ada Admin");
});
after(async () => { await db.db.close(); });
beforeEach(async () => {
  await db.pool.query(`DELETE FROM form_message_status`);
  await db.pool.query(`DELETE FROM form_message`);
  ids.length = 0;
  for (const [kind, name, msg, at] of [["contact", "Sam", "Hello there", "2026-12-01"], ["venture", "Vic", "Pitch 100%_done", "2026-12-02"], ["advisory", "Ana", "Strategy help", "2026-12-03"]]) {
    const { rows } = await db.pool.query(`INSERT INTO form_message(kind,name,email,message,created_at) VALUES($1,$2,$3,$4,$5) RETURNING id`, [kind, name, `${name.toLowerCase()}@visitor.example`, msg, at]);
    ids.push(Number(rows[0].id));
  }
});

test("new messages start in the Inbox, newest first", async () => {
  const { listInbox } = await inbox();
  const r = await listInbox({});
  assert.deepEqual(r.messages.map((m) => m.name), ["Ana", "Vic", "Sam"]);
  assert.deepEqual(r.boxes, { inbox: 3, replied: 0 });
  assert.equal(r.messages[0].replied, null);
  assert.equal((await listInbox({ box: "replied" })).total, 0);
});

test("manual move to Replied and back; counts, kinds and who moved it", async () => {
  const { listInbox, markReplied, markInbox } = await inbox();
  await markReplied(ids[1], "ada", "MANUAL");
  const replied = await listInbox({ box: "replied" });
  assert.deepEqual(replied.messages.map((m) => m.name), ["Vic"]);
  assert.equal(replied.messages[0].replied?.how, "MANUAL");
  assert.equal(replied.messages[0].replied?.by, "Ada Admin");
  assert.deepEqual(replied.byKind, { venture: 1, advisory: 0, contact: 0 });
  const box = await listInbox({});
  assert.deepEqual(box.boxes, { inbox: 2, replied: 1 });
  assert.equal(box.byKind.venture, 0);
  await markInbox(ids[1]);
  assert.deepEqual((await listInbox({})).boxes, { inbox: 3, replied: 0 });
});

test("a sent reply wins over a manual mark, and a later manual mark doesn't hide it", async () => {
  const { listInbox, markReplied } = await inbox();
  await markReplied(ids[0], "ada", "MANUAL");
  await markReplied(ids[0], "ada", "SENT");
  await markReplied(ids[0], "ada", "MANUAL");
  assert.equal((await listInbox({ box: "replied" })).messages[0].replied?.how, "SENT");
});

test("search and kind filters apply inside a box; LIKE wildcards are literal", async () => {
  const { listInbox, markReplied } = await inbox();
  assert.deepEqual((await listInbox({ search: "100%_" })).messages.map((m) => m.name), ["Vic"]);
  assert.equal((await listInbox({ search: "%" })).total, 1);
  assert.deepEqual((await listInbox({ kind: "advisory" })).messages.map((m) => m.name), ["Ana"]);
  await markReplied(ids[2], "ada", "MANUAL");
  assert.equal((await listInbox({ kind: "advisory" })).total, 0);
  assert.equal((await listInbox({ kind: "advisory", box: "replied" })).total, 1);
});

test("moving an unknown message is a 404", async () => {
  const { markReplied, markInbox } = await inbox();
  await assert.rejects(markReplied(999999, "ada", "MANUAL"), (e: { status?: number }) => e.status === 404);
  await assert.rejects(markInbox(999999), (e: { status?: number }) => e.status === 404);
});
