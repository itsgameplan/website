import { NextResponse } from "next/server";
import { requireUser } from "@/lib/permissions";
import { completeAuthorization, OAuthError } from "@/lib/intelligence/google-oauth";
import { loadPreferences } from "@/lib/intelligence/sync";
import { hasAnySource } from "@/lib/intelligence/eligibility";
import { enqueue } from "@/lib/intelligence/jobs";
import { intelligenceFlags } from "@/lib/intelligence/flags";

/**
 * Google redirects here after consent. The signed-in GamePlan member must be the one who started the flow
 * (state is bound to them); the code is exchanged server side with the PKCE verifier. Redirects back to settings
 * with a short status code only: no tokens or Google errors in the URL.
 */
export async function GET(req: Request) {
  const back = (q: string) => NextResponse.redirect(new URL(`/admin/settings/email?${q}`, req.url), { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  try {
    const user = await requireUser(req.headers);
    const { connectionId } = await completeAuthorization(user.id, new URL(req.url).searchParams);
    if (hasAnySource(await loadPreferences(connectionId))) await enqueue("GMAIL_INCREMENTAL", { connectionId, idempotencyKey: `incremental:${connectionId}` });
    if (intelligenceFlags().gmailPush) await enqueue("GMAIL_WATCH_RENEW", { connectionId, idempotencyKey: `watch:${connectionId}:connect` });
    return back("connected=1");
  } catch (error) {
    if (error instanceof OAuthError) return back(`error=${encodeURIComponent(error.code)}`);
    if (error instanceof Error && "status" in error && (error as { status: number }).status === 401) return NextResponse.redirect(new URL("/admin/login", req.url));
    console.error("[intelligence:oauth-callback]", error instanceof Error ? error.name : "error");
    return back("error=unexpected");
  }
}
