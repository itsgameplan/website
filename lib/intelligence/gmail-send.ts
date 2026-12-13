import { pool } from "@/lib/db";
import { isAdmin, type AppUser } from "@/lib/permissions";
import { AccessError } from "@/lib/intelligence/access";
import { intelligenceFlags, FeatureDisabledError } from "@/lib/intelligence/flags";
import { dropScope, hasSendScope, OAuthError, SEND_SCOPE } from "@/lib/intelligence/google-oauth";
import { gmail, GmailApiError } from "@/lib/intelligence/gmail-client";
import { markReplied } from "@/lib/message-inbox";

/**
 * Replies to website form messages (and, at the end of this file, to threads in the member's own mailbox), sent
 * through the clicking member's own Gmail (gmail.send).
 *
 * Human-initiated only: the callers are POST /api/messages/:id/reply and POST /api/admin/intelligence/email/:id
 * {action:"reply"}, which need a signed-in member, a same-origin request and the member pressing Send. Nothing in the worker, the AI code or the suggestion executor
 * imports this file (a test enforces that). The recipient is always the form message's own sender, never a value
 * from the request. Bodies are plain text and are not stored; the reply record keeps who, when, to whom and the
 * Gmail ids.
 */

export const LIMITS = { subject: 200, body: 20_000, perUserHour: 20, perUserDay: 100, perMessageHour: 5 };

/* ───────────── MIME (pure, tested) ───────────── */

const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const MSG_ID = /^<[^\s<>()\\,;:"[\]]{1,250}>$/;
 
const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/;

export class ReplyInputError extends AccessError {
  constructor(message: string) { super(message, 400); }
}

/** One mailbox address, no display name, no folding, no lists: anything else is rejected, never repaired. */
export function cleanAddress(value: string) {
  const v = value.trim();
  if (v.length > 254 || !ADDRESS.test(v)) throw new ReplyInputError("That email address can't be used.");
  return v;
}

export function cleanSubject(value: unknown) {
  if (typeof value !== "string") throw new ReplyInputError("Add a subject.");
  const v = value.trim();
  if (!v) throw new ReplyInputError("Add a subject.");
  if (CONTROL.test(v)) throw new ReplyInputError("The subject can't contain line breaks or control characters.");
  if (v.length > LIMITS.subject) throw new ReplyInputError(`Keep the subject under ${LIMITS.subject} characters.`);
  return v;
}

/** Plain text only: normalises line endings and drops control characters other than tab and newline. */
export function cleanBody(value: unknown) {
  if (typeof value !== "string") throw new ReplyInputError("Write a message.");
   
  const v = value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\s+$/, "");
  if (!v.trim()) throw new ReplyInputError("Write a message.");
  if (v.length > LIMITS.body) throw new ReplyInputError(`Keep the message under ${LIMITS.body.toLocaleString("en")} characters.`);
  return v;
}

const ascii = (s: string) => /^[\x20-\x7e]*$/.test(s);

/** RFC 2047 encoded words (UTF-8, base64), split on character boundaries so each word stays ≤ 75 chars. */
export function encodeWords(text: string, always = false) {
  if (!always && ascii(text) && !/=\?/.test(text)) return text;
  const words: string[] = [];
  let chunk = "";
  for (const ch of text) {
    if (Buffer.byteLength(chunk + ch, "utf8") > 45) { words.push(chunk); chunk = ""; }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join("\r\n ");
}

export type ReplyMime = { fromName?: string; from: string; to: string; subject: string; body: string; inReplyTo?: string | null; references?: string[] };

/** Builds the RFC 2822 message. Every header value is validated or encoded here, so no input can add a header. */
export function buildReplyMime(m: ReplyMime) {
  const from = cleanAddress(m.from), to = cleanAddress(m.to);
  const subject = cleanSubject(m.subject), body = cleanBody(m.body);
  const refs = (m.references ?? []).filter((r) => MSG_ID.test(r)).slice(-10);
  const inReplyTo = m.inReplyTo && MSG_ID.test(m.inReplyTo) ? m.inReplyTo : null;
   
  const name = (m.fromName ?? "").replace(/[\u0000-\u001f\u007f"\\<>]/g, "").trim().slice(0, 100);
  const headers = [
    `From: ${name ? `${encodeWords(name, true)} <${from}>` : from}`,
    `To: ${to}`,
    `Subject: ${encodeWords(subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`] : []),
    ...(refs.length ? [`References: ${refs.join(" ")}`] : []),
  ];
  const encoded = Buffer.from(body.replace(/\n/g, "\r\n"), "utf8").toString("base64").replace(/.{1,76}/g, "$&\r\n");
  return `${headers.join("\r\n")}\r\n\r\n${encoded}`;
}

export const toRaw = (mime: string) => Buffer.from(mime, "utf8").toString("base64url");

/** "On 10 Dec 2026, Name <a@b> wrote:" followed by the original, each line prefixed with "> ". */
export function quoteOriginal(m: { name: string; email: string; message: string; createdAt: string | Date }) {
  const when = new Date(m.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  return `On ${when} UTC, ${m.name} <${m.email}> wrote:\n${m.message.replace(/\r\n?/g, "\n").split("\n").map((l) => `> ${l}`).join("\n")}`;
}

export const DEFAULT_SUBJECT = "Re: your message to Gameplan";

/* ───────────── state ───────────── */

type FormRow = { id: string; name: string; email: string; message: string; created_at: Date };
type Conn = { id: string; status: string; email_address: string | null; granted_scopes: string[] | null };
type ReplyRow = { id: string; status: string; subject: string; gmail_message_id: string | null; gmail_thread_id: string | null; rfc822_message_id: string | null; sent_at: Date | null; created_at: Date; sent_by_name: string | null; connection_id: string | null };

async function formMessage(id: number) {
  const { rows } = await pool.query<FormRow>(`SELECT id, name, email, message, created_at FROM form_message WHERE id=$1`, [id]);
  if (!rows[0]) throw new AccessError("Message not found.", 404);
  return rows[0];
}

async function myConnection(userId: string) {
  const { rows } = await pool.query<Conn>(`SELECT id, status, email_address, granted_scopes FROM email_connection WHERE user_id=$1 AND provider='GMAIL'`, [userId]);
  return rows[0] ?? null;
}

async function repliesFor(formMessageId: number) {
  const { rows } = await pool.query<ReplyRow>(
    `SELECT r.id, r.status, r.subject, r.gmail_message_id, r.gmail_thread_id, r.rfc822_message_id, r.sent_at, r.created_at, r.connection_id, u.name AS sent_by_name
     FROM form_message_reply r LEFT JOIN "user" u ON u.id=r.sent_by WHERE r.form_message_id=$1 ORDER BY r.created_at`, [formMessageId]);
  return rows;
}

export type SendBlock = "disabled" | "not_connected" | "needs_reconnect" | "needs_send_permission";

function blocked(conn: Conn | null): SendBlock | null {
  if (!intelligenceFlags().gmailSend) return "disabled";
  if (!conn || conn.status === "DISCONNECTED" || conn.status === "REVOKED" || conn.status === "PENDING") return "not_connected";
  if (conn.status !== "ACTIVE") return "needs_reconnect";
  if (!hasSendScope(conn.granted_scopes)) return "needs_send_permission";
  return null;
}

function requireMessagesAccess(user: AppUser) {
  // same rule as the Messages page and its routes (requireAdmin): only owners and admins see form messages
  if (!isAdmin(user)) throw new AccessError("Admin access required.", 403);
}

/** What the compose view needs: who it goes to, the default subject and quote, whether sending is possible, history. */
export async function replyContext(user: AppUser, formMessageId: number) {
  requireMessagesAccess(user);
  const m = await formMessage(formMessageId);
  const conn = await myConnection(user.id);
  const replies = await repliesFor(formMessageId);
  const lastSent = [...replies].reverse().find((r) => r.status === "SENT");
  return {
    canSend: blocked(conn) === null,
    reason: blocked(conn),
    from: conn?.status === "ACTIVE" ? conn.email_address : null,
    to: m.email,
    subject: lastSent?.subject ?? DEFAULT_SUBJECT,
    quote: quoteOriginal({ name: m.name, email: m.email, message: m.message, createdAt: m.created_at }),
    replies: replies.map((r) => ({ id: r.id, status: r.status, sentBy: r.sent_by_name, sentAt: (r.sent_at ?? r.created_at).toISOString(), gmailMessageId: r.gmail_message_id, subject: r.subject })),
  };
}

async function enforceRateLimits(userId: string, formMessageId: number) {
  const { rows } = await pool.query<{ hour: number; day: number; msg: number }>(
    `SELECT count(*) FILTER (WHERE sent_by=$1 AND created_at > now() - interval '1 hour')::int AS hour,
            count(*) FILTER (WHERE sent_by=$1 AND created_at > now() - interval '1 day')::int AS day,
            count(*) FILTER (WHERE form_message_id=$2 AND created_at > now() - interval '1 hour')::int AS msg
     FROM form_message_reply WHERE (sent_by=$1 OR form_message_id=$2) AND created_at > now() - interval '1 day'`, [userId, formMessageId]);
  const r = rows[0];
  if (r.msg >= LIMITS.perMessageHour) throw new SendLimitError("This message has had several replies in the last hour. Wait a while before sending another.");
  if (r.hour >= LIMITS.perUserHour) throw new SendLimitError("You've sent a lot of replies in the last hour. Try again later.");
  if (r.day >= LIMITS.perUserDay) throw new SendLimitError("You've reached today's limit for replies sent from GamePlan.");
}

export class SendLimitError extends Error {
  status = 429 as const;
}

export class SendBlockedError extends Error {
  status = 409 as const;
  constructor(public reason: SendBlock) {
    super(reason === "disabled" ? "Sending from GamePlan is not enabled." : reason === "needs_send_permission" ? "Allow GamePlan to send from your Gmail first." : reason === "needs_reconnect" ? "Reconnect Gmail first." : "Connect Gmail first.");
  }
}

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * Sends one reply the member wrote, from their own Gmail, to the form message's sender.
 * clientToken makes a double click or a retried request send at most once.
 */
export async function sendReply(user: AppUser, formMessageId: number, input: { subject?: unknown; body?: unknown; clientToken?: unknown; includeQuote?: unknown }) {
  requireMessagesAccess(user);
  if (!intelligenceFlags().gmailSend) throw new FeatureDisabledError("Sending from Gmail");
  const clientToken = typeof input.clientToken === "string" && TOKEN.test(input.clientToken) ? input.clientToken : null;
  if (!clientToken) throw new ReplyInputError("Refresh the page and try again.");
  const subject = cleanSubject(input.subject);
  const m = await formMessage(formMessageId);
  // "Send email" straight from an AI draft: the original is quoted under the draft, as in the compose view
  const body = cleanBody(input.includeQuote === true && typeof input.body === "string"
    ? `${input.body.replace(/\s+$/, "")}\n\n${quoteOriginal({ name: m.name, email: m.email, message: m.message, createdAt: m.created_at })}`
    : input.body);
  const conn = await myConnection(user.id);
  const block = blocked(conn);
  if (block) throw new SendBlockedError(block);
  const to = cleanAddress(m.email);
  const from = cleanAddress(conn!.email_address ?? "");

  // at most once per token: an earlier attempt with the same token is reported, never repeated
  const prior = await pool.query<{ id: string; status: string; gmail_message_id: string | null; gmail_thread_id: string | null }>(
    `SELECT id, status, gmail_message_id, gmail_thread_id FROM form_message_reply WHERE sent_by=$1 AND client_token=$2`, [user.id, clientToken]);
  if (prior.rows[0]) {
    const p = prior.rows[0];
    if (p.status === "SENT") return { sent: true, replyId: p.id, gmailMessageId: p.gmail_message_id, threadId: p.gmail_thread_id, duplicate: true };
    throw new AccessError(p.status === "SENDING" ? "This reply is already being sent." : "This reply may already have been sent. Check your Gmail Sent folder before sending again.", 409);
  }
  await enforceRateLimits(user.id, formMessageId);

  // continue the Gmail thread of earlier replies sent from this mailbox
  const earlier = (await repliesFor(formMessageId)).filter((r) => r.status === "SENT" && r.connection_id === conn!.id && r.gmail_thread_id);
  const threadId = earlier.at(-1)?.gmail_thread_id ?? undefined;
  const refs = earlier.filter((r) => r.gmail_thread_id === threadId).map((r) => r.rfc822_message_id).filter((v): v is string => Boolean(v));
  const mime = buildReplyMime({ fromName: user.name, from, to, subject, body, inReplyTo: refs.at(-1) ?? null, references: refs });

  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO form_message_reply(form_message_id, sent_by, connection_id, client_token, status, from_address, to_address, subject)
     VALUES($1,$2,$3,$4,'SENDING',$5,$6,$7) ON CONFLICT (sent_by, client_token) DO NOTHING RETURNING id`,
    [formMessageId, user.id, conn!.id, clientToken, from, to, subject]);
  if (!inserted.rows[0]) throw new AccessError("This reply is already being sent.", 409);
  const replyId = inserted.rows[0].id;

  let sent: { id: string; threadId: string };
  try {
    sent = await gmail.send(conn!.id, toRaw(mime), threadId);
  } catch (error) {
    const definite = error instanceof OAuthError || (error instanceof GmailApiError && error.status < 500 && error.code !== "rate_limited");
    if (definite) {
      // Google refused it, so nothing was sent: forget the attempt so the member can try again
      await pool.query(`DELETE FROM form_message_reply WHERE id=$1`, [replyId]);
      if (error instanceof GmailApiError && error.code === "auth") { await dropScope(conn!.id, SEND_SCOPE); throw new SendBlockedError("needs_send_permission"); }
      if (error instanceof OAuthError) throw new SendBlockedError("needs_reconnect");
      throw new AccessError("Gmail didn't accept this message.", 400);
    }
    if (error instanceof GmailApiError && error.code === "rate_limited") {
      await pool.query(`DELETE FROM form_message_reply WHERE id=$1`, [replyId]);
      throw new SendLimitError("Gmail is limiting how fast you can send. Try again in a few minutes.");
    }
    // a timeout or 5xx may still have delivered it: keep the record so it is not sent twice by accident
    await pool.query(`UPDATE form_message_reply SET status='UNKNOWN' WHERE id=$1`, [replyId]);
    throw new AccessError("We couldn't confirm the reply was sent. Check your Gmail Sent folder before trying again.", 409);
  }
  let rfcId: string | null = null;
  try {
    const meta = await gmail.messageIdHeader(conn!.id, sent.id);
    const v = meta.payload?.headers?.find((h) => h.name.toLowerCase() === "message-id")?.value?.trim() ?? null;
    rfcId = v && MSG_ID.test(v) ? v : null;
  } catch { /* threading still works through threadId */ }
  await pool.query(`UPDATE form_message_reply SET status='SENT', gmail_message_id=$2, gmail_thread_id=$3, rfc822_message_id=$4, sent_at=now() WHERE id=$1`,
    [replyId, sent.id, sent.threadId, rfcId]);
  // a sent reply moves the message to Replied (best effort: the mail is already sent)
  try { await markReplied(formMessageId, user.id, "SENT"); } catch { /* the reply record above still shows it */ }
  return { sent: true, replyId, gmailMessageId: sent.id, threadId: sent.threadId, duplicate: false };
}

/* ───────────── replies to an email thread (Messages → Email) ───────────── */

/**
 * Same rules as the form replies above, for a thread in the member's own synced mailbox: sent only when the
 * member presses Send, from their own Gmail, inside the original Gmail thread. The recipient is always the
 * sender of the thread's latest inbound message, read from the database: never a value from the request, and
 * never anything an AI brief wrote. The body is the text the member sees in the reply box (an AI draft they
 * may have edited); it is not stored.
 */
type ThreadTarget = { gmail_thread_id: string; subject: string; connection_id: string; owner_id: string; to_address: string | null; to_name: string | null };

async function threadTarget(threadId: string) {
  const { rows } = await pool.query<ThreadTarget>(
    `SELECT t.gmail_thread_id, t.subject, t.connection_id, c.user_id AS owner_id, lm.from_address AS to_address, lm.from_name AS to_name
     FROM email_thread t JOIN email_connection c ON c.id=t.connection_id
     LEFT JOIN LATERAL (SELECT from_address, from_name FROM email_message m WHERE m.thread_id=t.id AND m.direction='INBOUND' AND m.deleted_at IS NULL AND m.relevance='ELIGIBLE'
       ORDER BY sent_at DESC NULLS LAST, id DESC LIMIT 1) lm ON true
     WHERE t.id=$1`, [threadId]);
  return rows[0] ?? null;
}

const replySubject = (subject: string) => (/^\s*re:/i.test(subject) ? subject.trim() : `Re: ${subject.trim() || "your email"}`).slice(0, LIMITS.subject);

/** Whether the member can send a reply to this thread from GamePlan, and to whom it would go. */
export async function threadReplyContext(user: AppUser, threadId: string) {
  const t = await threadTarget(threadId);
  if (!t || t.owner_id !== user.id) throw new AccessError("Thread not found.", 404);
  const conn = await myConnection(user.id);
  const reason: SendBlock | "no_recipient" | null = blocked(conn) ?? (t.to_address ? null : "no_recipient");
  return { canSend: reason === null, reason, to: t.to_address, toName: t.to_name, from: conn?.status === "ACTIVE" ? conn.email_address : null, subject: replySubject(t.subject) };
}

export async function sendThreadReply(user: AppUser, threadId: string, input: { body?: unknown; clientToken?: unknown }) {
  if (!intelligenceFlags().gmailSend) throw new FeatureDisabledError("Sending from Gmail");
  const clientToken = typeof input.clientToken === "string" && TOKEN.test(input.clientToken) ? input.clientToken : null;
  if (!clientToken) throw new ReplyInputError("Refresh the page and try again.");
  const body = cleanBody(input.body);
  const t = await threadTarget(threadId);
  if (!t || t.owner_id !== user.id) throw new AccessError("Thread not found.", 404);
  const conn = await myConnection(user.id);
  const block = blocked(conn);
  if (block) throw new SendBlockedError(block);
  if (String(conn!.id) !== String(t.connection_id)) throw new AccessError("Thread not found.", 404);
  if (!t.to_address) throw new ReplyInputError("There is no one to reply to in this thread yet.");
  const to = cleanAddress(t.to_address), from = cleanAddress(conn!.email_address ?? "");
  const subject = cleanSubject(replySubject(t.subject));

  const prior = await pool.query<{ id: string; status: string; gmail_message_id: string | null }>(`SELECT id, status, gmail_message_id FROM email_thread_reply WHERE sent_by=$1 AND client_token=$2`, [user.id, clientToken]);
  if (prior.rows[0]) {
    const p = prior.rows[0];
    if (p.status === "SENT") return { sent: true, replyId: p.id, gmailMessageId: p.gmail_message_id, to, duplicate: true };
    throw new AccessError(p.status === "SENDING" ? "This reply is already being sent." : "This reply may already have been sent. Check your Gmail Sent folder before sending again.", 409);
  }
  const rate = await pool.query<{ hour: number; day: number; thread: number }>(
    `SELECT (SELECT count(*) FROM email_thread_reply WHERE sent_by=$1 AND created_at > now() - interval '1 hour')::int + (SELECT count(*) FROM form_message_reply WHERE sent_by=$1 AND created_at > now() - interval '1 hour')::int AS hour,
            (SELECT count(*) FROM email_thread_reply WHERE sent_by=$1 AND created_at > now() - interval '1 day')::int + (SELECT count(*) FROM form_message_reply WHERE sent_by=$1 AND created_at > now() - interval '1 day')::int AS day,
            (SELECT count(*) FROM email_thread_reply WHERE thread_id=$2 AND created_at > now() - interval '1 hour')::int AS thread`, [user.id, threadId]);
  const r = rate.rows[0];
  if (r.thread >= LIMITS.perMessageHour) throw new SendLimitError("This thread has had several replies in the last hour. Wait a while before sending another.");
  if (r.hour >= LIMITS.perUserHour) throw new SendLimitError("You've sent a lot of replies in the last hour. Try again later.");
  if (r.day >= LIMITS.perUserDay) throw new SendLimitError("You've reached today's limit for replies sent from GamePlan.");

  // thread it properly: In-Reply-To the latest message, References the whole chain
  const ids = await pool.query<{ rfc822_message_id: string }>(`SELECT rfc822_message_id FROM email_message WHERE thread_id=$1 AND deleted_at IS NULL AND rfc822_message_id IS NOT NULL ORDER BY sent_at NULLS FIRST, id`, [threadId]);
  // stored without angle brackets (email-parse.ts)
  const refs = ids.rows.map((x) => `<${x.rfc822_message_id.trim().replace(/^<|>$/g, "")}>`).filter((v) => MSG_ID.test(v));
  const mime = buildReplyMime({ fromName: user.name, from, to, subject, body, inReplyTo: refs.at(-1) ?? null, references: refs });

  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO email_thread_reply(thread_id, sent_by, connection_id, client_token, status, to_address, subject) VALUES($1,$2,$3,$4,'SENDING',$5,$6)
     ON CONFLICT (sent_by, client_token) DO NOTHING RETURNING id`, [threadId, user.id, conn!.id, clientToken, to, subject]);
  if (!inserted.rows[0]) throw new AccessError("This reply is already being sent.", 409);
  const replyId = inserted.rows[0].id;

  let sent: { id: string; threadId: string };
  try {
    sent = await gmail.send(conn!.id, toRaw(mime), t.gmail_thread_id);
  } catch (error) {
    const definite = error instanceof OAuthError || (error instanceof GmailApiError && error.status < 500 && error.code !== "rate_limited");
    if (definite || (error instanceof GmailApiError && error.code === "rate_limited")) await pool.query(`DELETE FROM email_thread_reply WHERE id=$1`, [replyId]);
    if (definite) {
      if (error instanceof GmailApiError && error.code === "auth") { await dropScope(conn!.id, SEND_SCOPE); throw new SendBlockedError("needs_send_permission"); }
      if (error instanceof OAuthError) throw new SendBlockedError("needs_reconnect");
      throw new AccessError("Gmail didn't accept this message.", 400);
    }
    if (error instanceof GmailApiError && error.code === "rate_limited") throw new SendLimitError("Gmail is limiting how fast you can send. Try again in a few minutes.");
    // a timeout or 5xx may still have delivered it: keep the record so it is not sent twice by accident
    await pool.query(`UPDATE email_thread_reply SET status='UNKNOWN' WHERE id=$1`, [replyId]);
    throw new AccessError("We couldn't confirm the reply was sent. Check your Gmail Sent folder before trying again.", 409);
  }
  await pool.query(`UPDATE email_thread_reply SET status='SENT', gmail_message_id=$2, sent_at=now() WHERE id=$1`, [replyId, sent.id]);
  // answered: it leaves "Needs reply" (best effort, the mail is already sent)
  try { await pool.query(`UPDATE email_thread SET handled_at=now(), updated_at=now() WHERE id=$1`, [threadId]); } catch { /* the reply record above still shows it */ }
  return { sent: true, replyId, gmailMessageId: sent.id, to, duplicate: false };
}
