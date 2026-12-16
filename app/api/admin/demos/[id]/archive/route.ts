import { NextResponse, type NextRequest } from "next/server";
import { requireDemo } from "@/lib/demo-access";
import { archiveDemo } from "@/lib/hosting/demo-hosting";
import { failure, noStore } from "../../../http";

/** POST {archived: boolean}: hide a demo from daily work and close it to guests, or bring it back. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/demos/[id]/archive">) {
  try {
    const { id } = await ctx.params;
    const user = await requireDemo(req, id, { write: true });
    const body = await req.json().catch(() => null);
    await archiveDemo(id, body?.archived !== false, user);
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demos/[id]/archive", "Could not archive the demo."); }
}
