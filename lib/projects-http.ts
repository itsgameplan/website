import { NextResponse } from "next/server";
import { ProjectError } from "@/lib/projects";

export const privateHeaders = { "Cache-Control": "no-store" };
export function projectFailure(error: unknown) {
  if (error instanceof ProjectError || (error instanceof Error && "status" in error && typeof error.status === "number")) {
    return NextResponse.json({ error: error.message }, { status: (error as ProjectError).status, headers: privateHeaders });
  }
  console.error("[projects]", error);
  return NextResponse.json({ error: "Project request failed." }, { status: 500, headers: privateHeaders });
}
/**
 * Compares the browser's Origin with the host it actually requested. Uses the forwarded Host header, not
 * request.url: behind the host's proxy (Render) request.url is the internal address (localhost:10000).
 */
export function sameOrigin(request: Request) {
  const origin=request.headers.get("origin");
  // no Origin: not a browser form or fetch, unless the browser says another site sent it
  if (!origin) return !["cross-site","same-site"].includes(request.headers.get("sec-fetch-site") ?? "");
  const host=(request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host).split(",")[0].trim().toLowerCase();
  try { return new URL(origin).host.toLowerCase()===host; } catch { return false; }
}
export async function body(request: Request) {
  if (Number(request.headers.get("content-length")) > 100_000) throw new ProjectError("Request is too large.",413);
  const value=await request.json().catch(()=>null);
  if (!value || typeof value!=="object" || Array.isArray(value)) throw new ProjectError("Send a JSON object.");
  return value as Record<string,unknown>;
}
