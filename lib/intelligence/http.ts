import { NextResponse } from "next/server";
import { assertSameOrigin, PermissionError, requireUser, type AppUser } from "@/lib/permissions";
import { AccessError } from "@/lib/intelligence/access";
import { FeatureDisabledError, intelligenceFlags } from "@/lib/intelligence/flags";
import { OAuthError } from "@/lib/intelligence/google-oauth";

/**
 * Shared route wrapper for /api/admin/intelligence/*: signed-in staff only, master flag on, same-origin for writes,
 * known errors → their status, anything else → a generic 500 (logged without request bodies).
 */
export const noStore = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function readJson(req: Request, max = 50_000): Promise<Record<string, unknown>> {
  if (Number(req.headers.get("content-length")) > max) throw new AccessError("Request is too large.", 400);
  const text = await req.text();
  if (text.length > max) throw new AccessError("Request is too large.", 400);
  if (!text) return {};
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new AccessError("Send a JSON object.", 400); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new AccessError("Send a JSON object.", 400);
  return value as Record<string, unknown>;
}

export function errorResponse(error: unknown, where: string) {
  if (error instanceof AccessError || error instanceof PermissionError || error instanceof FeatureDisabledError || error instanceof OAuthError) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers: noStore });
  }
  if (error instanceof Error && "status" in error && typeof (error as { status: unknown }).status === "number" && (error as { status: number }).status < 500) {
    return NextResponse.json({ error: error.message }, { status: (error as { status: number }).status, headers: noStore });
  }
  console.error(`[intelligence:${where}]`, error instanceof Error ? `${error.name}${"code" in error ? ` (${String((error as { code: unknown }).code)})` : ""}` : "unknown error");
  return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500, headers: noStore });
}

export async function withUser<T>(req: Request, where: string, fn: (user: AppUser) => Promise<T>, opts: { write?: boolean; status?: number } = {}) {
  try {
    if (!intelligenceFlags().projectIntelligence) throw new FeatureDisabledError("Project Intelligence");
    if (opts.write) assertSameOrigin(req);
    const user = await requireUser(req.headers);
    const result = await fn(user);
    return result instanceof Response ? result : NextResponse.json(result ?? { ok: true }, { status: opts.status ?? 200, headers: noStore });
  } catch (error) {
    return errorResponse(error, where);
  }
}
