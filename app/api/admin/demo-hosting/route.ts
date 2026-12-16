import { NextResponse, type NextRequest } from "next/server";
import { demoScope, requireDemos } from "@/lib/demo-access";
import { hostingOptions, statusOf } from "@/lib/hosting/read";
import { failure, noStore } from "../http";

/** GET: can demos be deployed from GitHub, and what may this person choose? With ?ids=1,2: the current status of those demos. */
export async function GET(req: NextRequest) {
  try {
    const user = await requireDemos(req);
    const ids = req.nextUrl.searchParams.get("ids");
    if (ids === null) return NextResponse.json(await hostingOptions(), { headers: noStore });
    return NextResponse.json({ demos: await statusOf(ids.split(",").filter((i) => /^[1-9]\d{0,15}$/.test(i)).slice(0, 100), demoScope(user)) }, { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demo-hosting", "Could not load the deployment status."); }
}
