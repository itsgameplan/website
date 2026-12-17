import { NextResponse, type NextRequest } from "next/server";
import { renameSelf } from "@/lib/admins";
import { assertSameOrigin, requireUser } from "@/lib/permissions";
import { failure, noStore } from "../http";

/** PATCH {name}: change your own name. Every staff member may. */
export async function PATCH(req: NextRequest) {
  try {
    const user = await requireUser(req.headers);
    assertSameOrigin(req);
    const body = await req.json().catch(() => null);
    return NextResponse.json({ name: await renameSelf(user.id, body?.name) }, { headers: noStore });
  } catch (err) { return failure(err, "api/admin/me", "Could not save your name."); }
}
