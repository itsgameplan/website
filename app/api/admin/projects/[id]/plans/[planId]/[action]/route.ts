import { after, NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { approveImport } from "@/lib/planning/apply";
import { PlanError } from "@/lib/planning/errors";
import { planBody, planFailure } from "@/lib/planning/http";
import { startPlanJob } from "@/lib/planning/process";
import { cancelImport, retryImport } from "@/lib/planning/store";
import { privateHeaders, sameOrigin } from "@/lib/projects-http";

type Context = { params: Promise<{ id: string; planId: string; action: string }> };
export async function POST(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new PlanError("Invalid request origin.", 403);
    const { id, planId, action } = await params, user = await requireProjectEdit(request.headers, id);
    if (action === "approve") return NextResponse.json({ result: await approveImport(id, planId, await planBody(request), user.id) }, { headers: privateHeaders });
    if (action === "cancel") await cancelImport(id, planId);
    else if (action === "retry") { await retryImport(id, planId); after(() => startPlanJob(planId)); }
    else throw new PlanError("Not found.", 404);
    return NextResponse.json({ ok: true }, { headers: privateHeaders });
  } catch (error) { return planFailure(error); }
}
