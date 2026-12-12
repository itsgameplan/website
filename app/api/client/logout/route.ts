import { NextResponse, type NextRequest } from "next/server";
import { CLIENT_COOKIE, endSession } from "@/lib/client-portal";
import { assertSameOrigin } from "@/lib/permissions";

/** POST: ends the client portal session. */
export async function POST(req: NextRequest) {
  try { assertSameOrigin(req); } catch { return NextResponse.json({ error: "Invalid request origin." }, { status: 403 }); }
  await endSession(req.cookies.get(CLIENT_COOKIE)?.value).catch(() => {});
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(CLIENT_COOKIE);
  return res;
}
