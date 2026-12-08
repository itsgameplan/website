import { NextResponse, type NextRequest } from "next/server";
import { requireUser, PermissionError } from "@/lib/permissions";
import { dashboardData } from "@/lib/admin-data";

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req.headers);
    return NextResponse.json(await dashboardData(user), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (!(error instanceof PermissionError)) console.error("[api/admin/dashboard]", error);
    return NextResponse.json({ error: error instanceof PermissionError ? error.message : "Could not load dashboard." }, { status: error instanceof PermissionError ? error.status : 500, headers: { "Cache-Control": "no-store" } });
  }
}
