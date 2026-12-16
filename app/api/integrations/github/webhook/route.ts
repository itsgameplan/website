import { NextResponse } from "next/server";
import { hostingFlags } from "@/lib/hosting/config";
import { validSignature } from "@/lib/hosting/github";
import { handleDelivery } from "@/lib/hosting/repositories";

const MAX_BYTES = 25 * 1024 * 1024; // GitHub's own limit

/** The body, or null as soon as it is too large; the sender's own content-length is not trusted. */
async function readBody(req: Request) {
  if (Number(req.headers.get("content-length")) > MAX_BYTES) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  if (req.body) for await (const part of req.body as unknown as AsyncIterable<Uint8Array>) { size += part.length; if (size > MAX_BYTES) return null; parts.push(part); }
  return Buffer.concat(parts);
}

/**
 * GitHub App webhook. The signature is checked over the exact bytes before anything is read from them. A delivery only
 * updates what we know and wakes the worker; it never starts a build (Cloudflare does that itself). An error answers 500,
 * so the delivery shows as failed in GitHub and can be sent again.
 */
export async function POST(req: Request) {
  if (!hostingFlags().webhook) return new NextResponse(null, { status: 404 });
  const raw = await readBody(req);
  if (!raw) return new NextResponse(null, { status: 413 });
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"))) return new NextResponse(null, { status: 401 });
  const id = req.headers.get("x-github-delivery") ?? "", event = req.headers.get("x-github-event") ?? "";
  if (!/^[\w-]{8,100}$/.test(id) || !event) return new NextResponse(null, { status: 400 });
  let payload;
  try { payload = JSON.parse(raw.toString("utf8")); } catch { return new NextResponse(null, { status: 400 }); }
  if (!payload || typeof payload !== "object") return new NextResponse(null, { status: 400 });
  try { await handleDelivery(id, event.slice(0, 60), payload); return new NextResponse(null, { status: 204 }); }
  catch (error) { console.error("[github webhook]", event.slice(0, 60), error instanceof Error ? error.name : "error"); return new NextResponse(null, { status: 500 }); }
}
