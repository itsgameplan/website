import { NextResponse } from "next/server";
import { requireFinanceAccess } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
import { listReconciliations, reconcileMonth } from "@/lib/telemetry/price-admin";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  try { const { id } = await params; const user = await requireFinanceAccess(request.headers, id); return NextResponse.json({ items: await listReconciliations(id), can_add: user.role !== "PROJECT_MANAGER" }, { headers: privateHeaders }); }
  catch (error) { return projectFailure(error); }
}
/** Project managers with finance access can read; recording an invoice is for finance staff and admins, as with payments. */
export async function POST(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id } = await params, user = await requireFinanceAccess(request.headers, id);
    if (user.role === "PROJECT_MANAGER") throw new ProjectError("Finance access required.", 403);
    return NextResponse.json(await reconcileMonth(id, await body(request), user.id), { status: 201, headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
