import { NextResponse, type NextRequest } from "next/server";
import { DemoError } from "@/lib/demos";
import { changeHostingSettings, hostingSettings } from "@/lib/hosting/settings";
import { assertSameOrigin, requireAdmin } from "@/lib/permissions";
import { failure, noStore } from "../../http";

/** Settings → Integrations, admins only. GET: the state of GitHub and Cloudflare. POST {action, …}: check, connect, refresh, disconnect, allow a repository. */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req.headers);
    return NextResponse.json(await hostingSettings(), { headers: noStore });
  } catch (err) { return failure(err, "api/admin/integrations/hosting", "Could not load the integrations."); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAdmin(req.headers);
    assertSameOrigin(req);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") throw new DemoError("Send a JSON object.", 400);
    return NextResponse.json(await changeHostingSettings(body, user), { headers: noStore });
  } catch (err) { return failure(err, "api/admin/integrations/hosting", "Could not change the integration."); }
}
