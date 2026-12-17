import { NextResponse, type NextRequest } from "next/server";
import { CLIENT_COOKIE, renameViewer } from "@/lib/client-portal";
import { assertSameOrigin } from "@/lib/permissions";
import { personName } from "@/lib/person-name";

/** PATCH {name}: someone signed in to the client portal changes their own name. */
export async function PATCH(req: NextRequest) {
  try { assertSameOrigin(req); } catch { return NextResponse.json({ error: "Invalid request origin." }, { status: 403 }); }
  const body = await req.json().catch(() => null);
  const name = personName(body?.name);
  if (!name) return NextResponse.json({ error: "Enter a name of at most 120 characters." }, { status: 400 });
  try {
    if (!(await renameViewer(req.cookies.get(CLIENT_COOKIE)?.value, name))) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    return NextResponse.json({ name }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[api/client/profile]", err);
    return NextResponse.json({ error: "Could not save your name." }, { status: 500 });
  }
}
