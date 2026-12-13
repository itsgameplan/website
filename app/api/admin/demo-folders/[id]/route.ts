import { NextResponse, type NextRequest } from "next/server";
import { adminSession } from "@/lib/admins";
import { deleteDemoFolder, renameDemoFolder } from "@/lib/demo-folders";
import { assertSameOrigin } from "@/lib/permissions";
import { failure, noStore, unauthorized } from "../../http";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH {name?, hue?}: rename the folder and/or set its colour (hue 0-359, null = automatic). */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try {
    assertSameOrigin(req);
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await renameDemoFolder((await ctx.params).id, { name: body?.name, hue: body?.hue }), { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demo-folders/[id]", "Could not rename the folder."); }
}

/** DELETE: removes the folder; its demos stay, without a folder. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try {
    assertSameOrigin(req);
    await deleteDemoFolder((await ctx.params).id);
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demo-folders/[id]", "Could not delete the folder."); }
}
