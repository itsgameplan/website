import { NextResponse, type NextRequest } from "next/server";
import { adminSession } from "@/lib/admins";

/**
 * GET /admin/enter — the footer's sign-in link. Checks the session on the server before any page
 * renders: signed-in admins go straight to the panel, everyone else to the sign-in page.
 */
export async function GET(req: NextRequest) {
  const session = await adminSession(req.headers);
  const res = NextResponse.redirect(new URL(session ? "/admin" : "/admin/login", req.url), 303);
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
