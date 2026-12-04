import { NextResponse, type NextRequest } from "next/server";
import { adminSession } from "@/lib/admins";
import { removeGuest, updateGuest } from "@/lib/demos";
import { failure, idParam, noStore, unauthorized } from "../../http";
import { assertSameOrigin } from "@/lib/permissions";

/** PATCH {startsAt?, endsAt?, resetPassword?}: change the access window or issue a new password. DELETE: remove the guest. */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/guests/[id]">) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try { assertSameOrigin(req); } catch (err) { return failure(err, "api/admin/guests/[id]", "Invalid request."); }
  const id = idParam((await ctx.params).id);
  if (!id) return NextResponse.json({ error: "Bad guest id." }, { status: 400 });
  const body = await req.json().catch(() => null);
  try {
    return NextResponse.json(await updateGuest(id, { startsAt: body?.startsAt, endsAt: body?.endsAt, resetPassword: body?.resetPassword === true }), { headers: noStore });
  } catch (err) { return failure(err, "api/admin/guests/[id]", "Could not update the guest."); }
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/guests/[id]">) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try { assertSameOrigin(req); } catch (err) { return failure(err, "api/admin/guests/[id]", "Invalid request."); }
  const id = idParam((await ctx.params).id);
  if (!id) return NextResponse.json({ error: "Bad guest id." }, { status: 400 });
  try {
    await removeGuest(id);
    return NextResponse.json({ ok: true });
  } catch (err) { return failure(err, "api/admin/guests/[id]", "Could not remove the guest."); }
}
