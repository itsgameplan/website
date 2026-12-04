import { NextResponse, type NextRequest } from "next/server";
import { assertSameOrigin, PermissionError, requireFinanceAccess } from "@/lib/permissions";
import { FinanceError, updateManualCharge } from "@/lib/finance";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string; chargeId: string }> }) {
  try {
    assertSameOrigin(req);
    const { id: rawId, chargeId: rawChargeId } = await params;
    const id = Number(rawId), chargeId = Number(rawChargeId);
    if (![id, chargeId].every((value) => Number.isSafeInteger(value) && value > 0)) throw new FinanceError("Charge not found.", 404);
    const user = await requireFinanceAccess(req.headers, String(id));
    if (user.role === "PROJECT_MANAGER") throw new PermissionError("Finance edit access required.", 403);
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new FinanceError("Send a JSON object.");
    return NextResponse.json(await updateManualCharge(id, chargeId, user.id, input), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof FinanceError || error instanceof PermissionError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[charge-update]", error);
    return NextResponse.json({ error: "Could not update charge." }, { status: 500 });
  }
}
