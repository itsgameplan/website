import { NextResponse, type NextRequest } from "next/server";
import { adminSession, EMAIL_RE } from "@/lib/admins";
import { addFolderGuest } from "@/lib/demo-folder-guests";
import { assertSameOrigin } from "@/lib/permissions";
import { failure, idParam, noStore, str, unauthorized } from "../../../http";

/** POST {name, email, startsAt, endsAt}: a guest for every demo in this folder, with a random password (in the response, once). Admins only. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try {
    assertSameOrigin(req);
    const folderId = idParam((await ctx.params).id);
    if (!folderId) return NextResponse.json({ error: "Bad folder id." }, { status: 400 });
    const body = await req.json().catch(() => null);
    const name = str(body?.name, 120);
    const email = str(body?.email, 254).toLowerCase();
    if (!name) return NextResponse.json({ error: "Name is required." }, { status: 400 });
    if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
    return NextResponse.json(await addFolderGuest(folderId, { name, email, startsAt: body?.startsAt, endsAt: body?.endsAt }), { status: 201, headers: noStore });
  } catch (err) { return failure(err, "api/admin/demo-folders/[id]/guests", "Could not add the guest."); }
}
