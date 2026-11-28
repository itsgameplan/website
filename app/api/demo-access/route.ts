import { NextResponse, type NextRequest } from "next/server";
import { guestAccess } from "@/lib/demos";

/**
 * POST /api/demo-access {email, password} — public: a demo guest signs in and gets the demo(s)
 * whose access window is open now. Rate-limited per IP (per server instance).
 */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 10;
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > WINDOW_MS) hits.delete(k);
  return recent.length > MAX_PER_WINDOW;
}
const clientIp = (req: NextRequest) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";

export async function POST(req: NextRequest) {
  if (limited(clientIp(req))) return NextResponse.json({ ok: false, reason: "limited" }, { status: 429 });
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().slice(0, 254) : "";
  const password = typeof body?.password === "string" ? body.password.trim().slice(0, 200) : "";
  if (!email || !password) return NextResponse.json({ ok: false, reason: "invalid" }, { status: 400 });
  try {
    const result = await guestAccess(email, password);
    return NextResponse.json(result, { status: result.ok ? 200 : result.reason === "invalid" ? 401 : 403, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[api/demo-access] failed:", err);
    return NextResponse.json({ ok: false, reason: "error" }, { status: 500 });
  }
}
