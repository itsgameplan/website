import { NextResponse } from "next/server";
import { PermissionError, requireFinanceAccess, requireProjectAccess } from "@/lib/permissions";
import { privateHeaders, projectFailure } from "@/lib/projects-http";
import { analytics } from "@/lib/telemetry/reporting";

/** One project's production use. Everyone on the project sees how it is used; what it costs needs finance access. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await requireProjectAccess(request.headers, id);
    const finance = await requireFinanceAccess(request.headers, id).then(() => true, (error) => { if (error instanceof PermissionError) return false; throw error; });
    const data = await analytics(id, new URL(request.url).searchParams, finance);
    return data ? NextResponse.json(data, { headers: privateHeaders }) : NextResponse.json({ error: "This project's product doesn't use AI." }, { status: 404, headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
