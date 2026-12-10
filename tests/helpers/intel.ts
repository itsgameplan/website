/**
 * Shared test helpers for Project Intelligence integration tests: a fake Google (OAuth token endpoint + Gmail REST),
 * Gmail message builders, connections with real encrypted tokens, and direct suggestion inserts.
 * Synthetic data only: every address uses a reserved example domain.
 */
import { createHash } from "node:crypto";
import type { GmailMessage, GmailPart } from "@/lib/intelligence/email-parse";

type Pool = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number }> };

/* ───────────── Gmail message builder ───────────── */

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

export type BuildMessage = {
  id: string; threadId?: string; from: string; to?: string[]; cc?: string[]; subject: string; body?: string; html?: string;
  date?: string; labelIds?: string[]; messageId?: string; historyId?: string;
  attachments?: { filename: string; mimeType: string; size: number; attachmentId?: string }[];
};

export function gmailMessage(m: BuildMessage): GmailMessage {
  const date = m.date ?? "2026-12-01T10:00:00Z";
  const headers = [
    { name: "From", value: m.from }, { name: "To", value: (m.to ?? ["pm1@gameplan.example"]).join(", ") },
    ...(m.cc?.length ? [{ name: "Cc", value: m.cc.join(", ") }] : []),
    { name: "Subject", value: m.subject }, { name: "Date", value: new Date(date).toUTCString() },
    { name: "Message-ID", value: `<${m.messageId ?? `${m.id}@mail.example`}>` },
  ];
  const parts: GmailPart[] = [];
  if (m.body !== undefined) parts.push({ partId: "0.0", mimeType: "text/plain", body: { size: m.body.length, data: b64url(m.body) } });
  if (m.html !== undefined) parts.push({ partId: "0.1", mimeType: "text/html", body: { size: m.html.length, data: b64url(m.html) } });
  const attachments: GmailPart[] = (m.attachments ?? []).map((a, i) => ({ partId: String(i + 1), mimeType: a.mimeType, filename: a.filename, body: { size: a.size, attachmentId: a.attachmentId ?? `att${i}` } }));
  return {
    id: m.id, threadId: m.threadId ?? `thr-${m.id}`, historyId: m.historyId, labelIds: m.labelIds ?? ["INBOX"], snippet: (m.body ?? "").slice(0, 80),
    internalDate: String(new Date(date).getTime()),
    payload: { mimeType: "multipart/mixed", headers, parts: [{ partId: "0", mimeType: "multipart/alternative", parts }, ...attachments] },
  };
}

/* ───────────── fake Google ───────────── */

type Reply = { status: number; body?: unknown; headers?: Record<string, string> };
const json = (r: Reply) => new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json", ...(r.headers ?? {}) } });

export type HistoryPage = { history?: unknown[]; nextPageToken?: string; historyId?: string };

/** In-memory Google: OAuth token endpoint, revoke endpoint and the Gmail endpoints the client uses. */
export class FakeGoogle {
  calls: { method: string; url: URL; body: string }[] = [];
  messages = new Map<string, GmailMessage>();
  /** messages.send calls: decoded MIME and the threadId asked for */
  sent: { mime: string; threadId?: string }[] = [];
  /** ids returned by messages.list, in order (the real API pre-filters with q; local eligibility re-checks) */
  listOrder: string[] = [];
  profile = { emailAddress: "pm1@gameplan.example", historyId: "1000" };
  /** history responses keyed by page token ("" = first page); a function can inspect startHistoryId */
  history: (startHistoryId: string, pageToken: string) => Reply = () => ({ status: 200, body: { historyId: this.profile.historyId } });
  /** one-shot failures: first matching rule wins and is consumed `times` times */
  failures: { path: RegExp; reply: Reply; times: number }[] = [];
  token: (params: URLSearchParams) => Reply = (p) => p.get("grant_type") === "refresh_token"
    ? { status: 200, body: { access_token: `ya29.refreshed-${this.calls.length}`, expires_in: 3600, scope: "openid email https://www.googleapis.com/auth/gmail.readonly" } }
    : { status: 400, body: { error: "invalid_request" } };

  fail(path: RegExp, status: number, times = 1, headers?: Record<string, string>) { this.failures.push({ path, reply: { status, body: { error: { code: status } }, headers }, times }); }
  add(...ms: GmailMessage[]) { for (const m of ms) { this.messages.set(m.id, m); this.listOrder.push(m.id); } }
  count(path: RegExp) { return this.calls.filter((c) => path.test(c.url.pathname + c.url.search)).length; }

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const body = init?.body == null ? "" : String(init.body);
    this.calls.push({ method: init?.method ?? "GET", url, body });
    const where = url.pathname + url.search;
    const failure = this.failures.find((f) => f.times > 0 && f.path.test(where));
    if (failure) { failure.times--; return json(failure.reply); }
    if (url.host === "oauth2.googleapis.com" && url.pathname === "/token") return json(this.token(new URLSearchParams(body)));
    if (url.host === "oauth2.googleapis.com" && url.pathname === "/revoke") return json({ status: 200, body: {} });
    if (url.host !== "gmail.googleapis.com") return json({ status: 404 });
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    if (!/^Bearer ya29\./.test(auth)) return json({ status: 401, body: { error: "unauthenticated" } });
    const path = url.pathname.replace("/gmail/v1/users/me", "");
    if (path === "/profile") return json({ status: 200, body: this.profile });
    if (path === "/messages") {
      const size = Number(url.searchParams.get("maxResults") ?? 100), start = Number(url.searchParams.get("pageToken") ?? 0);
      const ids = this.listOrder.slice(start, start + size);
      const next = start + size < this.listOrder.length ? String(start + size) : undefined;
      return json({ status: 200, body: { messages: ids.map((id) => ({ id, threadId: this.messages.get(id)?.threadId ?? id })), ...(next ? { nextPageToken: next } : {}) } });
    }
    if (path === "/messages/send" && init?.method === "POST") {
      const { raw, threadId } = JSON.parse(body) as { raw: string; threadId?: string };
      this.sent.push({ mime: Buffer.from(raw, "base64url").toString("utf8"), threadId });
      const id = `sent-${this.sent.length}`, thread = threadId ?? `thr-sent-${this.sent.length}`;
      this.messages.set(id, { id, threadId: thread, payload: { mimeType: "text/plain", headers: [{ name: "Message-ID", value: `<${id}@mail.gmail.example>` }] } } as unknown as GmailMessage);
      return json({ status: 200, body: { id, threadId: thread, labelIds: ["SENT"] } });
    }
    const msg = /^\/messages\/([^/]+)$/.exec(path);
    if (msg) {
      const m = this.messages.get(decodeURIComponent(msg[1]));
      return m ? json({ status: 200, body: m }) : json({ status: 404, body: { error: "not found" } });
    }
    if (path === "/history") return json(this.history(url.searchParams.get("startHistoryId") ?? "", url.searchParams.get("pageToken") ?? ""));
    return json({ status: 404 });
  };
}

/** Unsigned id_token as Google's token endpoint would return it (only its payload is read). */
export function fakeIdToken(claims: Record<string, unknown>) {
  return `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify(claims))}.sig`;
}

/* ───────────── database helpers ───────────── */

export type PrefOverrides = Partial<{ labelIds: string[]; approvedAddresses: string[]; approvedDomains: string[]; selectedThreadIds: string[]; excludedAddresses: string[]; excludedDomains: string[]; historyStartDate: string; allowAi: boolean; allowSharing: boolean }>;

/** ACTIVE connection with real AES-GCM encrypted tokens (needs enableAll() for the key). The access token is valid for an hour. */
export async function addLiveConnection(pool: Pool, userId: string, prefs: PrefOverrides = {}, opts: { accessToken?: string; refreshToken?: string; expiresInMs?: number } = {}) {
  const { encryptSecret } = await import("@/lib/intelligence/crypto");
  const refresh = encryptSecret(opts.refreshToken ?? `1//refresh-${userId}`, `refresh:${userId}`);
  const access = encryptSecret(opts.accessToken ?? `ya29.access-${userId}`, `access:${userId}`);
  const { rows } = await pool.query(`INSERT INTO email_connection(user_id,email_address,status,granted_scopes,refresh_token_ciphertext,access_token_ciphertext,access_token_expires_at,token_key_version,connected_at)
    VALUES($1,$2,'ACTIVE',$3,$4,$5,$6,1,now()) RETURNING id`,
    [userId, `${userId}@gameplan.example`, ["openid", "email", "https://www.googleapis.com/auth/gmail.readonly"], refresh, access, new Date(Date.now() + (opts.expiresInMs ?? 3_600_000))]);
  const id = String(rows[0].id);
  await pool.query(`INSERT INTO email_sync_preference(connection_id,label_ids,approved_addresses,approved_domains,selected_thread_ids,excluded_addresses,excluded_domains,history_start_date,allow_ai_processing,allow_project_sharing)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [id, prefs.labelIds ?? [], prefs.approvedAddresses ?? [], prefs.approvedDomains ?? ["client.example"], prefs.selectedThreadIds ?? [], prefs.excludedAddresses ?? [], prefs.excludedDomains ?? [], prefs.historyStartDate ?? "2026-11-01", prefs.allowAi ?? true, prefs.allowSharing ?? false]);
  await pool.query(`INSERT INTO email_sync_state(connection_id) VALUES($1)`, [id]);
  return id;
}

let seq = 0;
export type SuggestionInsert = {
  type: string; threadId?: string | null; status?: string; supported?: boolean; targetType?: string | null; targetId?: string | null; title?: string;
  payload?: Record<string, unknown>; snapshot?: Record<string, unknown> | null; evidence?: { emailRef: string; messageId: string; quote: string }[];
  restrictedFinancial?: boolean; contractual?: boolean; expiresAt?: Date | null; priority?: string; risk?: string;
};
/** Inserts a suggestion row directly (bypassing analysis) and returns its id. */
export async function addSuggestion(pool: Pool, projectId: string, s: SuggestionInsert) {
  const n = ++seq;
  const key = createHash("sha256").update(`test-${n}-${s.type}`).digest("hex");
  const { rows } = await pool.query(`INSERT INTO ai_project_suggestion(project_id,thread_id,type,status,supported,target_type,target_id,title,description,original_payload,current_snapshot,evidence,reasoning,confidence,priority,risk,restricted_financial,contractual,dedupe_key,model,prompt_version,idempotency_key,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,'',$9::jsonb,$10::jsonb,$11::jsonb,'test',0.8,$12,$13,$14,$15,$16,'test','test',$16,$17) RETURNING id`,
    [projectId, s.threadId ?? null, s.type, s.status ?? "PENDING", s.supported ?? true, s.targetType ?? null, s.targetId ?? null, s.title ?? `${s.type} #${n}`,
      JSON.stringify(s.payload ?? {}), s.snapshot ? JSON.stringify(s.snapshot) : null, JSON.stringify(s.evidence ?? [{ emailRef: "E1", messageId: "1", quote: "synthetic quote" }]),
      s.priority ?? "NORMAL", s.risk ?? "LOW", s.restrictedFinancial ?? false, s.contractual ?? false, key, s.expiresAt === undefined ? new Date(Date.now() + 86_400_000) : s.expiresAt]);
  return String(rows[0].id);
}

export async function count(pool: Pool, sql: string, params: unknown[] = []) {
  const { rows } = await pool.query(sql, params);
  return Number(Object.values(rows[0] ?? { n: 0 })[0]);
}

export const asJson = <T = unknown>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
