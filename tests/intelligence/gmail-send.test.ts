import { strict as assert } from "node:assert";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addUser, enableAll } from "../helpers/seed";
import { addLiveConnection, FakeGoogle } from "../helpers/intel";
import type { AppUser } from "@/lib/permissions";

/**
 * Replies to website form messages through the member's own Gmail: MIME building and header-injection defences,
 * who may send, the send permission, at-most-once sending, thread continuation and rate limits.
 * Every address and message here is synthetic.
 */
const SEND = "https://www.googleapis.com/auth/gmail.send";
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let google: FakeGoogle;
let admin: AppUser, member: AppUser;
let formId = 0;

const mod = () => import("@/lib/intelligence/gmail-send");
const oauth = () => import("@/lib/intelligence/google-oauth");
const decode = (mime: string) => {
  const [head, body] = mime.split("\r\n\r\n");
  return { head, body: Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8") };
};
const tok = () => `tok_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
const status = (e: unknown) => (e as { status?: number }).status;
const grantSend = (connId: string) => db.pool.query(`UPDATE email_connection SET granted_scopes=array_append(granted_scopes,$2) WHERE id=$1`, [connId, SEND]);

before(async () => {
  enableAll();
  process.env.GMAIL_SEND_ENABLED = "true";
  db = await installTestDatabase();
  const { MESSAGES_SCHEMA } = await import("@/lib/messages");
  await db.pool.query(MESSAGES_SCHEMA);
  await db.pool.query((await import("@/lib/message-inbox")).MESSAGE_STATUS_SCHEMA);
  admin = await addUser(db.pool, "owen", "ADMIN", "Owen Admin");
  member = await addUser(db.pool, "mia", "MEMBER");
});
after(async () => { (await oauth()).setGoogleFetchForTests(null); delete process.env.GMAIL_SEND_ENABLED; await db.db.close(); });
beforeEach(async () => {
  process.env.GMAIL_SEND_ENABLED = "true";
  google = new FakeGoogle();
  (await oauth()).setGoogleFetchForTests(google.fetch);
  await db.pool.query(`DELETE FROM form_message_reply`);
  await db.pool.query(`DELETE FROM form_message_status`);
  await db.pool.query(`DELETE FROM email_connection`);
  const { rows } = await db.pool.query(`INSERT INTO form_message(kind,name,email,message,locale) VALUES('contact','Sam Visitor','sam@visitor.example',$1,'en') RETURNING id`, ["Hello,\nI'd like a demo."]);
  formId = Number(rows[0].id);
});

describe("MIME", () => {
  test("plain-text UTF-8 message with encoded headers and threading ids", async () => {
    const { buildReplyMime } = await mod();
    const mime = buildReplyMime({ fromName: "Owen \"Admin\"", from: "owen@gameplan.example", to: "sam@visitor.example", subject: "Re: مرحبا", body: "Hi Sam,\nThanks!\n\n> quoted", inReplyTo: "<a@b.example>", references: ["<a@b.example>", "bad id", "<c@d.example>"] });
    const { head, body } = decode(mime);
    assert.match(head, /^From: =\?UTF-8\?B\?[^?]+\?= <owen@gameplan\.example>\r\n/);
    assert.match(head, /\r\nTo: sam@visitor\.example\r\n/);
    assert.match(head, /\r\nSubject: =\?UTF-8\?B\?/);
    assert.match(head, /Content-Type: text\/plain; charset="UTF-8"/);
    assert.match(head, /\r\nIn-Reply-To: <a@b\.example>/);
    assert.match(head, /\r\nReferences: <a@b\.example> <c@d\.example>$/);
    assert.equal(body, "Hi Sam,\r\nThanks!\r\n\r\n> quoted");
    const subject = /Subject: (.*)/.exec(head)![1].replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, "base64").toString("utf8"));
    assert.equal(subject, "Re: مرحبا");
  });

  test("header injection and bad addresses are rejected, not repaired", async () => {
    const { buildReplyMime } = await mod();
    const base = { from: "owen@gameplan.example", to: "sam@visitor.example", subject: "Hi", body: "x" };
    for (const bad of [
      { subject: "Hi\r\nBcc: evil@attacker.example" }, { subject: "Hi\nX-Evil: 1" }, { subject: "" },
      { to: "sam@visitor.example\r\nBcc: evil@attacker.example" }, { to: "sam@visitor.example, evil@attacker.example" },
      { to: "Sam <sam@visitor.example>" }, { to: "not-an-address" }, { from: "owen@gameplan.example\nBcc: x@y.example" },
      { body: "   " }, { body: "x".repeat(20_001) }, { subject: "s".repeat(201) },
    ]) assert.throws(() => buildReplyMime({ ...base, ...bad }), (e) => status(e) === 400, JSON.stringify(bad));
    // a long or unicode subject is folded into encoded words, never a raw line break
    const mime = buildReplyMime({ ...base, subject: "Re: " + "ä".repeat(150) });
    for (const line of mime.split("\r\n\r\n")[0].split("\r\n")) assert.ok(line.length <= 998);
    assert.ok(!/\r\n(?![ A-Z])/.test(mime.split("\r\n\r\n")[0]));
  });

  test("quote of the original message", async () => {
    const { quoteOriginal } = await mod();
    const q = quoteOriginal({ name: "Sam", email: "sam@visitor.example", message: "a\r\nb", createdAt: "2026-12-01T09:30:00Z" });
    assert.match(q, /^On 1 Dec 2026, 09:30 UTC, Sam <sam@visitor\.example> wrote:\n> a\n> b$/);
  });
});

describe("who can send, and when", () => {
  test("only owners and admins (same rule as the Messages page)", async () => {
    const { replyContext, sendReply } = await mod();
    await assert.rejects(replyContext(member, formId), (e) => status(e) === 403);
    await assert.rejects(sendReply(member, formId, { subject: "Hi", body: "x", clientToken: tok() }), (e) => status(e) === 403);
    assert.equal(google.sent.length, 0);
  });

  test("switched off, not connected, read-only connection: nothing is sent", async () => {
    const { replyContext, sendReply } = await mod();
    process.env.GMAIL_SEND_ENABLED = "false";
    assert.equal((await replyContext(admin, formId)).reason, "disabled");
    await assert.rejects(sendReply(admin, formId, { subject: "Hi", body: "x", clientToken: tok() }), (e) => status(e) === 404);
    process.env.GMAIL_SEND_ENABLED = "true";
    assert.equal((await replyContext(admin, formId)).reason, "not_connected");
    await assert.rejects(sendReply(admin, formId, { subject: "Hi", body: "x", clientToken: tok() }), (e: { reason?: string }) => e.reason === "not_connected");
    await addLiveConnection(db.pool, admin.id);
    const ctx = await replyContext(admin, formId);
    assert.equal(ctx.canSend, false);
    assert.equal(ctx.reason, "needs_send_permission");
    await assert.rejects(sendReply(admin, formId, { subject: "Hi", body: "x", clientToken: tok() }), (e: { reason?: string }) => e.reason === "needs_send_permission");
    assert.equal(google.sent.length, 0);
    assert.equal(Number((await db.pool.query(`SELECT count(*) FROM form_message_reply`)).rows[0].count), 0);
  });

  test("sending code is reachable only from the reply route", () => {
    const root = join(__dirname, "..", "..");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (["node_modules", ".next", "generated", "tests", ".git"].includes(name)) continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(name)) files.push(p);
      }
    };
    for (const d of ["app", "lib", "components", "scripts"]) walk(join(root, d));
    const importers = files.filter((f) => /intelligence\/gmail-send/.test(readFileSync(f, "utf8"))).map((f) => relative(root, f).replace(/\\/g, "/"));
    assert.deepEqual(importers.sort(), ["app/api/admin/intelligence/email/[id]/route.ts", "app/api/messages/[id]/reply/route.ts"]);
    const senders = files.filter((f) => /gmail\.send\(/.test(readFileSync(f, "utf8"))).map((f) => relative(root, f).replace(/\\/g, "/"));
    assert.deepEqual(senders, ["lib/intelligence/gmail-send.ts"]);
  });
});

describe("sending", () => {
  test("goes to the form's sender from the member's own Gmail, is recorded, and is sent at most once per token", async () => {
    const { replyContext, sendReply } = await mod();
    const conn = await addLiveConnection(db.pool, admin.id);
    await grantSend(conn);
    const ctx = await replyContext(admin, formId);
    assert.equal(ctx.canSend, true);
    assert.equal(ctx.to, "sam@visitor.example");
    assert.match(ctx.quote, /> I'd like a demo\.$/);
    const clientToken = tok();
    // a "to" in the request is ignored: the recipient always comes from the stored message
    const r = await sendReply(admin, formId, { subject: ctx.subject, body: "Hi Sam,\nHappy to help.", clientToken, to: "evil@attacker.example" } as never);
    assert.equal(r.sent, true);
    assert.equal(google.sent.length, 1);
    const { head, body } = decode(google.sent[0].mime);
    assert.match(head, /\r\nTo: sam@visitor\.example\r\n/);
    assert.match(head, /<owen@gameplan\.example>/);
    assert.ok(!/attacker/.test(google.sent[0].mime));
    assert.equal(body, "Hi Sam,\r\nHappy to help.");
    const row = (await db.pool.query(`SELECT * FROM form_message_reply`)).rows[0];
    assert.equal(row.status, "SENT");
    assert.equal(row.sent_by, admin.id);
    assert.equal(row.gmail_message_id, "sent-1");
    assert.equal(row.rfc822_message_id, "<sent-1@mail.gmail.example>");
    assert.ok(row.sent_at);
    // double click / retried request with the same token
    const again = await sendReply(admin, formId, { subject: ctx.subject, body: "Hi Sam,\nHappy to help.", clientToken });
    assert.equal(again.duplicate, true);
    assert.equal(google.sent.length, 1);
    assert.equal((await replyContext(admin, formId)).replies[0].sentBy, "Owen Admin");
    // a sent reply moves the message to Replied on its own
    const status = (await db.pool.query(`SELECT replied_how, replied_by FROM form_message_status WHERE form_message_id=$1`, [formId])).rows[0];
    assert.deepEqual(status, { replied_how: "SENT", replied_by: admin.id });
  });

  test("Send email from an AI draft quotes the original under the draft", async () => {
    const { sendReply } = await mod();
    await grantSend(await addLiveConnection(db.pool, admin.id));
    await sendReply(admin, formId, { subject: "Re: your message to Gameplan", body: "Thanks Sam!\n", includeQuote: true, clientToken: tok() });
    const { body } = decode(google.sent[0].mime);
    assert.match(body, /^Thanks Sam!\r\n\r\nOn .* UTC, Sam Visitor <sam@visitor\.example> wrote:\r\n> Hello,\r\n> I'd like a demo\.$/);
  });

  test("a second reply continues the Gmail thread", async () => {
    const { sendReply } = await mod();
    await grantSend(await addLiveConnection(db.pool, admin.id));
    await sendReply(admin, formId, { subject: "Re: your message to Gameplan", body: "First", clientToken: tok() });
    await sendReply(admin, formId, { subject: "Re: your message to Gameplan", body: "Second", clientToken: tok() });
    assert.equal(google.sent[1].threadId, "thr-sent-1");
    assert.match(decode(google.sent[1].mime).head, /\r\nIn-Reply-To: <sent-1@mail\.gmail\.example>\r\nReferences: <sent-1@mail\.gmail\.example>$/);
  });

  test("rate limit per message", async () => {
    const { sendReply, LIMITS } = await mod();
    await grantSend(await addLiveConnection(db.pool, admin.id));
    for (let i = 0; i < LIMITS.perMessageHour; i++) await sendReply(admin, formId, { subject: "Re", body: `n${i}`, clientToken: tok() });
    await assert.rejects(sendReply(admin, formId, { subject: "Re", body: "one more", clientToken: tok() }), (e) => status(e) === 429);
    assert.equal(google.sent.length, LIMITS.perMessageHour);
  });

  test("a 5xx is never retried and blocks a resend with the same token", async () => {
    const { sendReply } = await mod();
    await grantSend(await addLiveConnection(db.pool, admin.id));
    google.fail(/\/messages\/send/, 503, 5);
    const clientToken = tok();
    await assert.rejects(sendReply(admin, formId, { subject: "Re", body: "x", clientToken }), (e) => status(e) === 409);
    assert.equal(google.count(/\/messages\/send/), 1);
    assert.equal((await db.pool.query(`SELECT status FROM form_message_reply`)).rows[0].status, "UNKNOWN");
    await assert.rejects(sendReply(admin, formId, { subject: "Re", body: "x", clientToken }), (e) => status(e) === 409);
    assert.equal(google.count(/\/messages\/send/), 1);
  });

  test("Google refusing the scope drops it locally and asks for permission again", async () => {
    const { sendReply } = await mod();
    const conn = await addLiveConnection(db.pool, admin.id);
    await grantSend(conn);
    google.fail(/\/messages\/send/, 403, 1);
    await assert.rejects(sendReply(admin, formId, { subject: "Re", body: "x", clientToken: tok() }), (e: { reason?: string }) => e.reason === "needs_send_permission");
    const scopes = (await db.pool.query(`SELECT granted_scopes FROM email_connection WHERE id=$1`, [conn])).rows[0].granted_scopes as string[];
    assert.ok(!scopes.includes(SEND));
    assert.equal(Number((await db.pool.query(`SELECT count(*) FROM form_message_reply`)).rows[0].count), 0);
  });
});

describe("send permission (incremental consent)", () => {
  test("asked for only on request, alongside the read scope; reconnect keeps it", async () => {
    const { startAuthorization } = await oauth();
    const plain = new URL(await startAuthorization(admin.id));
    assert.ok(!plain.searchParams.get("scope")!.includes(SEND));
    const withSend = new URL(await startAuthorization(admin.id, undefined, { send: true, returnTo: "/admin" }));
    assert.deepEqual(withSend.searchParams.get("scope")!.split(" "), ["openid", "email", "https://www.googleapis.com/auth/gmail.readonly", SEND]);
    assert.equal(withSend.searchParams.get("include_granted_scopes"), "true");
    const state = await db.pool.query(`SELECT wants_send, return_to FROM email_oauth_state WHERE user_id=$1`, [admin.id]);
    assert.deepEqual(state.rows[0], { wants_send: true, return_to: "/admin" });
    // a member who already allowed sending keeps it when they simply reconnect
    await grantSend(await addLiveConnection(db.pool, admin.id));
    const reconnect = new URL(await startAuthorization(admin.id));
    assert.ok(reconnect.searchParams.get("scope")!.includes(SEND));
    // never anywhere else than the allowed pages
    await startAuthorization(member.id, undefined, { returnTo: "https://evil.example/" });
    assert.equal((await db.pool.query(`SELECT return_to FROM email_oauth_state WHERE user_id=$1`, [member.id])).rows[0].return_to, "/admin/settings/email");
    process.env.GMAIL_SEND_ENABLED = "false";
    await assert.rejects(startAuthorization(admin.id, undefined, { send: true }), (e) => status(e) === 404);
  });
});
