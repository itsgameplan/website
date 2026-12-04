import { NextResponse, type NextRequest } from "next/server";
import { adminSession, removeAdmin, resetAdminPassword } from "@/lib/admins";
import { failure, noStore, unauthorized } from "../../http";
import { assertSameOrigin } from "@/lib/permissions";

/** PATCH {resetPassword: true}: a new random password for that admin. DELETE: remove the admin (not yourself). */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/members/[id]">) {
  const session = await adminSession(req.headers);
  if (!session) return unauthorized();
  try { assertSameOrigin(req); } catch (err) { return failure(err, "api/admin/members/[id]", "Invalid request."); }
  const { id } = await ctx.params;
  const body = await req.json().catch(() => null);
  if (!body?.resetPassword) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  if (id === session.user.id) return NextResponse.json({ error: "Use Change password for your own account." }, { status: 400 });
  try {
    return NextResponse.json({ password: await resetAdminPassword(id) }, { headers: noStore });
  } catch (err) { return failure(err, "api/admin/members/[id]", "Could not reset the password."); }
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/members/[id]">) {
  const session = await adminSession(req.headers);
  if (!session) return unauthorized();
  try { assertSameOrigin(req); } catch (err) { return failure(err, "api/admin/members/[id]", "Invalid request."); }
  const { id } = await ctx.params;
  if (id === session.user.id) return NextResponse.json({ error: "You can't remove yourself." }, { status: 400 });
  try {
    await removeAdmin(id);
    return NextResponse.json({ ok: true });
  } catch (err) { return failure(err, "api/admin/members/[id]", "Could not remove the admin."); }
}
