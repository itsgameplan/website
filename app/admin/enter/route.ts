import type { NextRequest } from "next/server";
import { isAdmin, requireUser } from "@/lib/permissions";

/**
 * GET /admin/enter — the footer's sign-in link. Checks the session on the server before any page
 * renders: signed-in admins go straight to the panel, everyone else to the sign-in page.
 *
 * The Location is a relative path on purpose: behind the host's proxy (Render), req.url is the
 * internal address (localhost:10000), so an absolute URL built from it sends visitors there.
 * Browsers resolve a relative Location against the address they actually requested.
 */
export async function GET(req: NextRequest) {
  const user = await requireUser(req.headers).catch(() => null);
  return new Response(null, {
    status: 303,
    headers: { Location: user ? (isAdmin(user) ? "/admin" : "/admin/dashboard") : "/admin/login", "Cache-Control": "private, no-store" },
  });
}
