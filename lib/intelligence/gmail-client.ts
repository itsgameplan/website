import { accessTokenFor, googleFetch, OAuthError } from "@/lib/intelligence/google-oauth";
import type { GmailMessage } from "@/lib/intelligence/email-parse";

/**
 * Minimal Gmail REST client (read endpoints, watch/stop, and messages.send for replies a member writes and sends
 * from the Messages page; see gmail-send.ts). Every call is scoped to one member's connection and its own access
 * token. History ids stay strings end to end (they exceed 2^53).
 */
const BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

export class GmailApiError extends Error {
  constructor(message: string, public status: number, public code: "rate_limited" | "not_found" | "history_expired" | "auth" | "server" | "bad_request") { super(message); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call<T>(connectionId: string, path: string, init: RequestInit & { query?: Record<string, string | string[] | undefined>; noRetry?: boolean } = {}, attempt = 0): Promise<T> {
  const token = await accessTokenFor(connectionId);
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(init.query ?? {})) {
    if (v === undefined) continue;
    for (const item of Array.isArray(v) ? v : [v]) url.searchParams.append(k, item);
  }
  const { noRetry, query: _query, ...fetchInit } = init;
  void _query;
  const res = await googleFetch(url, { ...fetchInit, headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}) } });
  if (res.ok) return (res.status === 204 ? {} : await res.json()) as T;
  const retryable = res.status === 429 || res.status >= 500 || (res.status === 403 && /rateLimitExceeded|userRateLimitExceeded/.test(await res.clone().text().catch(() => "")));
  // a send is never retried: a 5xx may still have delivered the mail
  if (retryable && attempt < 4 && !noRetry) {
    const retryAfter = Number(res.headers.get("retry-after"));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 30) * 1000 : Math.min(30_000, 500 * 2 ** attempt + Math.random() * 250));
    return call<T>(connectionId, path, init, attempt + 1);
  }
  if (res.status === 401) throw new OAuthError("Gmail authorization is no longer valid.", 409, "revoked");
  if (res.status === 404) throw new GmailApiError("Not found.", 404, path.startsWith("/history") ? "history_expired" : "not_found");
  if (retryable) throw new GmailApiError("Gmail is rate limiting or unavailable.", res.status, res.status === 429 || res.status === 403 ? "rate_limited" : "server");
  throw new GmailApiError(`Gmail request failed (${res.status}).`, res.status, res.status === 403 ? "auth" : "bad_request");
}

export const gmail = {
  profile: (c: string) => call<{ emailAddress: string; historyId: string }>(c, "/profile"),
  labels: (c: string) => call<{ labels?: { id: string; name: string; type: string }[] }>(c, "/labels"),
  listMessages: (c: string, q: string, pageToken?: string, maxResults = 100) =>
    call<{ messages?: { id: string; threadId: string }[]; nextPageToken?: string; resultSizeEstimate?: number }>(c, "/messages", { query: { q, pageToken, maxResults: String(maxResults), includeSpamTrash: "false" } }),
  getMessage: (c: string, id: string) => call<GmailMessage>(c, `/messages/${encodeURIComponent(id)}`, { query: { format: "full" } }),
  getThreadIds: (c: string, threadId: string) => call<{ id: string; messages?: { id: string }[] }>(c, `/threads/${encodeURIComponent(threadId)}`, { query: { format: "minimal" } }),
  history: (c: string, startHistoryId: string, pageToken?: string) =>
    call<{ history?: { id: string; messagesAdded?: { message: { id: string; threadId: string; labelIds?: string[] } }[]; messagesDeleted?: { message: { id: string; threadId: string } }[]; labelsAdded?: { message: { id: string; threadId: string; labelIds?: string[] } }[]; labelsRemoved?: { message: { id: string; threadId: string; labelIds?: string[] } }[] }[]; nextPageToken?: string; historyId?: string }>(
      c, "/history", { query: { startHistoryId, pageToken, historyTypes: ["messageAdded", "messageDeleted", "labelAdded", "labelRemoved"], maxResults: "500" } }),
  watch: (c: string, topicName: string, labelIds?: string[]) =>
    call<{ historyId: string; expiration: string }>(c, "/watch", { method: "POST", body: JSON.stringify({ topicName, ...(labelIds?.length ? { labelIds, labelFilterBehavior: "include" } : {}) }) }),
  stop: (c: string) => call<Record<string, never>>(c, "/stop", { method: "POST" }),
  /** Sends one RFC 2822 message the member wrote (base64url `raw`). Only gmail-send.ts calls this. */
  send: (c: string, raw: string, threadId?: string) =>
    call<{ id: string; threadId: string; labelIds?: string[] }>(c, "/messages/send", { method: "POST", body: JSON.stringify({ raw, ...(threadId ? { threadId } : {}) }), noRetry: true }),
  messageIdHeader: (c: string, id: string) =>
    call<{ payload?: { headers?: { name: string; value: string }[] } }>(c, `/messages/${encodeURIComponent(id)}`, { query: { format: "metadata", metadataHeaders: "Message-ID" } }),
  attachment: (c: string, messageId: string, attachmentId: string) =>
    call<{ size: number; data: string }>(c, `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`),
};

/** Compares Gmail history ids without converting them to JS numbers. */
export function historyIdGreater(a: string, b: string | null | undefined) {
  if (!b) return true;
  if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) return false;
  return BigInt(a) > BigInt(b);
}
