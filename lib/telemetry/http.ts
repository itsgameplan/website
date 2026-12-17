import { NextResponse } from "next/server";
import { authenticate, ingest, noteRefusal, type Sender } from "@/lib/telemetry/ingest";
import { LIMITS, type BatchResult } from "@/packages/ai-telemetry/src/contract";

/**
 * The public intake, POST /api/telemetry/v1/events and /batch. For servers only: no cookies are read and no CORS
 * headers are sent, so a web page can't use it. An answer never repeats what was sent, apart from event ids.
 */
const noStore = { "Cache-Control": "no-store" };
const refuse = (status: number, code: string, message: string, headers: Record<string, string> = {}) => NextResponse.json({ error: { code, message } }, { status, headers: { ...noStore, ...headers } });

/** At most `max` (requests, or events with `weight`) per key and minute, counted per server process: enough to stop a runaway loop from filling the database. */
function perMinute(max: number) {
  const windows = new Map<string, { start: number; count: number }>(); let swept = 0;
  return (key: string, weight = 1, now = Date.now()) => {
    const w = windows.get(key);
    if (!w || now - w.start >= 60_000) {
      if (windows.size > 10_000 && now - swept >= 60_000) { swept = now; for (const [k, v] of windows) if (now - v.start >= 60_000) windows.delete(k); }
      windows.set(key, { start: now, count: weight }); return 0;
    }
    return (w.count += weight) > max ? Math.ceil((w.start + 60_000 - now) / 1000) : 0;
  };
}
export const REQUESTS_PER_MINUTE = 6000, EVENTS_PER_MINUTE = 60_000;
const requests = perMinute(REQUESTS_PER_MINUTE), stored = perMinute(EVENTS_PER_MINUTE), wrongKeys = perMinute(300);
const sourceOf = (req: Request) => req.headers.get("x-forwarded-for")?.split(",").at(-1)!.trim() || "unknown"; // the last one was added by our own host, the others by anyone

/** The body as JSON, read piece by piece so a wrong content-length can't get past the limit. */
async function readJson(req: Request): Promise<{ value: unknown } | { status: 400 | 413 }> {
  if (Number(req.headers.get("content-length")) > LIMITS.bodyBytes) return { status: 413 };
  const parts: Uint8Array[] = []; let size = 0;
  if (req.body) for await (const part of req.body as unknown as AsyncIterable<Uint8Array>) { size += part.byteLength; if (size > LIMITS.bodyBytes) return { status: 413 }; parts.push(part); }
  try { return { value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts))) }; } catch { return { status: 400 }; }
}

async function receive(req: Request, handle: (sender: Sender, value: unknown) => Promise<NextResponse>): Promise<NextResponse> {
  try {
    const sender = await authenticate(req.headers.get("authorization"));
    if ("status" in sender) {
      const wait = wrongKeys(sourceOf(req));
      if (wait) return refuse(429, "rate_limited", "Too many requests.", { "Retry-After": String(wait) });
      return sender.status === 401 ? refuse(401, "invalid_key", "The key is missing, wrong or no longer valid.", { "WWW-Authenticate": "Bearer" }) : refuse(403, "monitoring_off", "Monitoring is off for this deployment.");
    }
    const wait = requests(sender.deploymentId);
    if (wait) { await noteRefusal(sender.deploymentId, "rate_limited"); return refuse(429, "rate_limited", "Too many requests. Send events in batches.", { "Retry-After": String(wait) }); }
    if (!/^application\/json\b/i.test(req.headers.get("content-type") ?? "")) return refuse(415, "unsupported_media_type", "Send application/json.");
    if (!/^(identity)?$/i.test(req.headers.get("content-encoding") ?? "")) return refuse(415, "unsupported_encoding", "Send the body uncompressed.");
    const body = await readJson(req);
    if ("status" in body) { await noteRefusal(sender.deploymentId, body.status === 413 ? "too_large" : "invalid_json"); return body.status === 413 ? refuse(413, "too_large", `At most ${LIMITS.bodyBytes} bytes per request.`) : refuse(400, "invalid_json", "The body is not valid JSON."); }
    const events = (body.value as { events?: unknown } | null)?.events, full = stored(sender.deploymentId, Array.isArray(events) ? Math.min(events.length, LIMITS.batchEvents) : 1);
    if (full) { await noteRefusal(sender.deploymentId, "rate_limited"); return refuse(429, "rate_limited", "Too many events.", { "Retry-After": String(full) }); }
    return await handle(sender, body.value);
  } catch (error) {
    // names and codes only: a database message can contain the values of an event
    console.error("[telemetry] intake failed", error instanceof Error ? error.name : "error", (error as { code?: string }).code ?? "");
    return refuse(503, "unavailable", "The events were not stored. Send them again with the same ids.", { "Retry-After": "5" });
  }
}

/** One event: 202 stored, 200 already known, 422 refused. */
export const receiveEvent = (req: Request) => receive(req, async (sender, value) => {
  const [{ status, eventId, code, field, warnings }] = (await ingest(sender, [value])).results;
  if (status === "rejected") return NextResponse.json({ error: { code, message: "The event was refused.", ...(field ? { field } : {}) } }, { status: 422, headers: noStore });
  return NextResponse.json({ status, eventId, ...(warnings ? { warnings } : {}) }, { status: status === "accepted" ? 202 : 200, headers: noStore });
});

/** Many events: always 200 with an answer per event, unless the request as a whole can't be read. */
export const receiveBatch = (req: Request) => receive(req, async (sender, value) => {
  const events = (value as { events?: unknown } | null)?.events;
  if (!Array.isArray(events) || !events.length || Object.keys(value as object).length !== 1) return refuse(422, "invalid_batch", 'Send {"events": [...]} with at least one event.');
  if (events.length > LIMITS.batchEvents) return refuse(413, "too_many_events", `At most ${LIMITS.batchEvents} events per request.`);
  return NextResponse.json((await ingest(sender, events)) satisfies BatchResult, { headers: noStore });
});
