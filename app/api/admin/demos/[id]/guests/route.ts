import { NextResponse, type NextRequest } from "next/server";
import { adminSession, EMAIL_RE } from "@/lib/admins";
import { addGuest } from "@/lib/demos";
import { failure, idParam, noStore, str, unauthorized } from "../../../http";
import { assertSameOrigin } from "@/lib/permissions";

/** POST {name, email, startsAt, endsAt}: a guest for this demo, with a random password (in the response, once). */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/demos/[id]/guests">) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try { assertSameOrigin(req); } catch (err) { return failure(err, "api/admin/demos/[id]/guests", "Invalid request."); }
  const demoId = idParam((await ctx.params).id);
  if (!demoId) return NextResponse.json({ error: "Bad demo id." }, { status: 400 });
  const body = await req.json().catch(() => null);
  const name = str(body?.name, 120);
  const email = str(body?.email, 254).toLowerCase();
  if (!name) return NextResponse.json({ error: "Name is required." }, { status: 400 });
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
  try {
    return NextResponse.json(await addGuest(demoId, { name, email, startsAt: body?.startsAt, endsAt: body?.endsAt }), { status: 201, headers: noStore });
  } catch (err) { return failure(err, "api/admin/demos/[id]/guests", "Could not add the guest."); }
}
