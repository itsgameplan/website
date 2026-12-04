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
export function sameOrigin(request: Request) {
  const origin=request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host===new URL(request.url).host; } catch { return false; }
}
export async function body(request: Request) {
  if (Number(request.headers.get("content-length")) > 100_000) throw new ProjectError("Request is too large.",413);
  const value=await request.json().catch(()=>null);
  if (!value || typeof value!=="object" || Array.isArray(value)) throw new ProjectError("Send a JSON object.");
  return value as Record<string,unknown>;
}
