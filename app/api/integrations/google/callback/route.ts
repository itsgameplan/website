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
 *
 * Locations are relative on purpose: behind the host's proxy (Render), req.url is the internal address
 * (localhost:10000), so an absolute URL built from it sends the browser there. Browsers resolve a relative
 * Location against the address they actually requested.
 */
const go = (location: string) =>
  new NextResponse(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

export async function GET(req: Request) {
  const back = (q: string) => go(`/admin/settings/email?${q}`);
  try {
    const user = await requireUser(req.headers);
    const { connectionId, returnTo, sendRequested, sendGranted } = await completeAuthorization(user.id, new URL(req.url).searchParams);
    if (hasAnySource(await loadPreferences(connectionId))) await enqueue("GMAIL_INCREMENTAL", { connectionId, idempotencyKey: `incremental:${connectionId}` });
    if (intelligenceFlags().gmailPush) await enqueue("GMAIL_WATCH_RENEW", { connectionId, idempotencyKey: `watch:${connectionId}:connect` });
    // returnTo is one of a fixed list of admin paths (google-oauth.ts), never taken from the URL
    return go(`${returnTo}?connected=1${sendRequested ? `&send=${sendGranted ? 1 : 0}` : ""}`);
  } catch (error) {
    if (error instanceof OAuthError) return back(`error=${encodeURIComponent(error.code)}`);
    if (error instanceof Error && "status" in error && (error as { status: number }).status === 401) return go("/admin/login");
    console.error("[intelligence:oauth-callback]", error instanceof Error ? error.name : "error");
    return back("error=unexpected");
  }
}
