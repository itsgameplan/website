import { NextResponse, type NextRequest } from "next/server";
import { adminSession } from "@/lib/admins";
import { demoScope, requireDemos } from "@/lib/demo-access";
import { createDemoFolder, listDemoFolders } from "@/lib/demo-folders";
import { assertSameOrigin } from "@/lib/permissions";
import { failure, noStore, unauthorized } from "../http";

/** GET: the folders on the Demos page with their demo counts. POST {name}: a new folder. */
export async function GET(req: NextRequest) {
  try { return NextResponse.json(await listDemoFolders(demoScope(await requireDemos(req))), { headers: noStore }); }
  catch (err) { return failure(err, "api/admin/demo-folders", "Could not load the folders."); }
}

export async function POST(req: NextRequest) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try {
    assertSameOrigin(req);
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await createDemoFolder({ name: body?.name }), { status: 201, headers: noStore });
  } catch (err) { return failure(err, "api/admin/demo-folders", "Could not create the folder."); }
}
