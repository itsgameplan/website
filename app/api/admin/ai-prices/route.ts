import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
import { addPrice, listPrices, unpricedModels } from "@/lib/telemetry/price-admin";

export async function GET(request: Request) {
  try { await requireAdmin(request.headers); const [prices, unpriced] = await Promise.all([listPrices(), unpricedModels()]); return NextResponse.json({ prices, unpriced }, { headers: privateHeaders }); }
  catch (error) { return projectFailure(error); }
}
export async function POST(request: Request) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const user = await requireAdmin(request.headers);
    return NextResponse.json({ id: await addPrice(await body(request), user.id) }, { status: 201, headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
