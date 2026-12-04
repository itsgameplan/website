import { NextResponse, type NextRequest } from "next/server";
import { adminSession } from "@/lib/admins";
import { deleteDemo } from "@/lib/demos";
import { failure, idParam, unauthorized } from "../../http";
import { assertSameOrigin } from "@/lib/permissions";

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
