import { NextResponse, type NextRequest } from "next/server";
import { adminSession } from "@/lib/admins";
import { deleteDemo } from "@/lib/demos";
import { moveDemoToFolder } from "@/lib/demo-folders";
import { failure, idParam, noStore, unauthorized } from "../../http";
import { assertSameOrigin } from "@/lib/permissions";

/** PATCH {folderId}: file the demo under a folder (null = no folder). */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/demos/[id]">) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try {
    assertSameOrigin(req);
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await moveDemoToFolder((await ctx.params).id, body?.folderId ?? null), { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demos/[id]", "Could not move the demo."); }
}

/** DELETE: remove the demo, its image and all of its guests. */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/demos/[id]">) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try { assertSameOrigin(req); } catch (err) { return failure(err, "api/admin/demos/[id]", "Invalid request."); }
  const id = idParam((await ctx.params).id);
  if (!id) return NextResponse.json({ error: "Bad demo id." }, { status: 400 });
  try {
    await deleteDemo(id);
    return NextResponse.json({ ok: true });
  } catch (err) { return failure(err, "api/admin/demos/[id]", "Could not remove the demo."); }
}
