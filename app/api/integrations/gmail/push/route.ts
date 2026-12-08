import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { parsePushBody, PushAuthError, verifyPushRequest } from "@/lib/intelligence/pubsub";
import { enqueue } from "@/lib/intelligence/jobs";
import { intelligenceFlags } from "@/lib/intelligence/flags";

/**
 * Gmail → Pub/Sub push endpoint. Verifies the Google-signed OIDC token (audience + service account) before
 * reading the body, de-duplicates deliveries by Pub/Sub message id, and only enqueues an incremental sync:
 * the notification's historyId is never trusted as a cursor (sync reads history from the stored cursor).
 * Always answers quickly; 2xx tells Pub/Sub not to redeliver.
 */
export async function POST(req: Request) {
  if (!intelligenceFlags().gmailPush) return new NextResponse(null, { status: 404 });
  try { await verifyPushRequest(req.headers.get("authorization")); }
  catch (error) { return new NextResponse(null, { status: error instanceof PushAuthError ? 401 : 500 }); }
  if (Number(req.headers.get("content-length")) > 10_000) return new NextResponse(null, { status: 413 });
  const note = parsePushBody(await req.json().catch(() => null));
  if (!note) return new NextResponse(null, { status: 204 }); // malformed: acknowledge, nothing to do
  const fresh = await pool.query(`INSERT INTO gmail_push_event(pubsub_message_id,email_address,history_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [note.messageId, note.emailAddress, note.historyId]);
  if (!fresh.rowCount) return new NextResponse(null, { status: 204 });
  const { rows } = await pool.query<{ id: string }>(`SELECT id FROM email_connection WHERE lower(email_address)=$1 AND status='ACTIVE'`, [note.emailAddress]);
  for (const r of rows) await enqueue("GMAIL_INCREMENTAL", { connectionId: String(r.id), idempotencyKey: `incremental:${r.id}` });
  return new NextResponse(null, { status: 204 });
}
