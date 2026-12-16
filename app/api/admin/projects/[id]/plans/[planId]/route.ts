import { NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { PlanError } from "@/lib/planning/errors";
import { planBody, planFailure } from "@/lib/planning/http";
import { getImport, saveProposal, sourceText } from "@/lib/planning/store";
import { privateHeaders, sameOrigin } from "@/lib/projects-http";

type Context = { params: Promise<{ id: string; planId: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    const { id, planId } = await params;
    await requireProjectEdit(request.headers, id);
    const body = new URL(request.url).searchParams.has("source") ? { text: await sourceText(id, planId) } : await getImport(id, planId);
    return NextResponse.json(body, { headers: privateHeaders });
  } catch (error) { return planFailure(error); }
}
export async function PATCH(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new PlanError("Invalid request origin.", 403);
    const { id, planId } = await params;
    await requireProjectEdit(request.headers, id);
    return NextResponse.json(await saveProposal(id, planId, await planBody(request)), { headers: privateHeaders });
  } catch (error) { return planFailure(error); }
}
