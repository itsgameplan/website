import { NextResponse, type NextRequest } from "next/server";
import { CLIENT_COOKIE, SESSION_DAYS, clientLogin } from "@/lib/client-portal";
import { guestAccess } from "@/lib/demos";
import { failureLimiter, ipLimiter } from "@/lib/rate-limit";

/**
 * POST /api/client/login {email, password} (public). A client account opens a portal session (httpOnly cookie)
 * and the page goes to the dashboard. Otherwise the details are tried as a demo-only guest login, which goes
 * straight to the open demo(s) as before. Rate-limited per IP.
 */
const limited = ipLimiter(10, 10 * 60 * 1000);

/** Wrong passwords: 8 for one email from one address, 60 for one email from anywhere, per 15 minutes. */
const guesses = failureLimiter(8, 60, 15 * 60 * 1000);

export async function POST(req: NextRequest) {
  if (limited(req)) return NextResponse.json({ ok: false, reason: "limited" }, { status: 429 });
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().slice(0, 254) : "";
  const password = typeof body?.password === "string" ? body.password.trim().slice(0, 200) : "";
  if (!email || !password) return NextResponse.json({ ok: false, reason: "invalid" }, { status: 400 });
  if (guesses.blocked(req, email)) return NextResponse.json({ ok: false, reason: "limited" }, { status: 429 });
  const headers = { "Cache-Control": "no-store" };
  try {
    const login = await clientLogin(email, password);
    if (login.kind === "client") {
      const res = NextResponse.json({ ok: true, kind: "client" }, { headers });
      res.cookies.set(CLIENT_COOKIE, login.token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: login.expires, maxAge: SESSION_DAYS * 86_400 });
      return res;
    }
    const demo = await guestAccess(email, password);
    if (demo.ok) return NextResponse.json({ ok: true, kind: "demo", demos: demo.demos }, { headers });
    if (demo.reason === "invalid") guesses.failed(req, email);
    return NextResponse.json(demo, { status: demo.reason === "invalid" ? 401 : 403, headers });
  } catch (err) {
    console.error("[api/client/login] failed:", err);
    return NextResponse.json({ ok: false, reason: "error" }, { status: 500 });
  }
}
