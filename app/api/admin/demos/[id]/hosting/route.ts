import { NextResponse, type NextRequest } from "next/server";
import { requireDemo } from "@/lib/demo-access";
import { DemoError } from "@/lib/demos";
import { configureHosting, HOSTING_ACTIONS, hostingAction, type HostingAction } from "@/lib/hosting/demo-hosting";
import { deploymentHistory } from "@/lib/hosting/read";
import { failure, noStore } from "../../../http";

type Ctx = RouteContext<"/api/admin/demos/[id]/hosting">;
const WHERE = "api/admin/demos/[id]/hosting";

/** GET: the deployment history. POST {action, confirm?}: deploy, disconnect, reconnect, unpublish, publish or delete the hosting. PATCH: build settings and privacy (admins). */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    await requireDemo(req, id);
    return NextResponse.json({ deployments: await deploymentHistory(id) }, { headers: noStore });
  } catch (err) { return failure(err, WHERE, "Could not load the deployments."); }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const user = await requireDemo(req, id, { write: true });
    const body = await req.json().catch(() => null);
    if (!HOSTING_ACTIONS.includes(body?.action)) throw new DemoError("Unknown action.", 400);
    await hostingAction(id, body.action as HostingAction, user, body.confirm);
    return NextResponse.json({ ok: true }, { status: 202, headers: noStore });
  } catch (err) { return failure(err, WHERE, "Could not change the demo's hosting."); }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const user = await requireDemo(req, id, { write: true });
    await configureHosting(id, (await req.json().catch(() => null)) ?? {}, user);
    return NextResponse.json({ ok: true }, { status: 202, headers: noStore });
  } catch (err) { return failure(err, WHERE, "Could not save the settings."); }
}
