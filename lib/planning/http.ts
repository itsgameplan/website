import { NextResponse } from "next/server";
import { PlanError } from "@/lib/planning/errors";
import { privateHeaders, projectFailure } from "@/lib/projects-http";

export function planFailure(error: unknown) {
  if (error instanceof PlanError) return NextResponse.json({ error: error.message, ...error.extra }, { status: error.status, headers: privateHeaders });
  return projectFailure(error);
}
const MAX_BODY = 4 * 1024 * 1024;
/** A JSON body with room for a large plan (the shared reader stops at 100 KB). */
export async function planBody(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get("content-length")) > MAX_BODY) throw new PlanError("This is too large to send.", 413);
  const text = await request.text();
  if (text.length > MAX_BODY) throw new PlanError("This is too large to send.", 413);
  let value: unknown = null;
  try { value = JSON.parse(text); } catch { /* answered below */ }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PlanError("Send a JSON object.");
  return value as Record<string, unknown>;
}
