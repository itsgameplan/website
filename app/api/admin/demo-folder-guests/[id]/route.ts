import { NextResponse, type NextRequest } from "next/server";
import { adminSession } from "@/lib/admins";
import { removeFolderGuest, updateFolderGuest } from "@/lib/demo-folder-guests";
import { assertSameOrigin } from "@/lib/permissions";
import { failure, idParam, noStore, unauthorized } from "../../http";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH {startsAt?, endsAt?, resetPassword?}: change the access window or issue a new password. DELETE: remove the guest. Admins only. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try {
    assertSameOrigin(req);
    const id = idParam((await ctx.params).id);
    if (!id) return NextResponse.json({ error: "Bad guest id." }, { status: 400 });
    const body = await req.json().catch(() => null);
    return NextResponse.json(await updateFolderGuest(id, { startsAt: body?.startsAt, endsAt: body?.endsAt, resetPassword: body?.resetPassword === true }), { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demo-folder-guests/[id]", "Could not update the guest."); }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try {
    assertSameOrigin(req);
    const id = idParam((await ctx.params).id);
    if (!id) return NextResponse.json({ error: "Bad guest id." }, { status: 400 });
    await removeFolderGuest(id);
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demo-folder-guests/[id]", "Could not remove the guest."); }
}
