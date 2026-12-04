import { NextResponse, type NextRequest } from "next/server";
import { requireFinanceAccess, assertSameOrigin, PermissionError } from "@/lib/permissions";
import { addFee, addManualCharge, FinanceError, generateRecurringCharges, getProjectFinance, recordPayment, setContract, setFeeState, voidCharge } from "@/lib/finance";

const noStore = { "Cache-Control": "no-store" };
const parseId = (raw: string) => { const id = Number(raw); return Number.isSafeInteger(id) && id > 0 ? id : null; };
function failed(error: unknown) {
  if (error instanceof FinanceError || error instanceof PermissionError) return NextResponse.json({ error: error.message }, { status: error.status, headers: noStore });
  console.error("[project-finance]", error);
  return NextResponse.json({ error: "Could not update project finance." }, { status: 500, headers: noStore });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: noStore });
  try {
    await requireFinanceAccess(req.headers, String(id));
    return NextResponse.json(await getProjectFinance(id), { headers: noStore });
  } catch (error) { return failed(error); }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: noStore });
  try {
    assertSameOrigin(req);
    const user = await requireFinanceAccess(req.headers, String(id));
    if (user.role === "PROJECT_MANAGER") throw new PermissionError("Finance edit access required.", 403);
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new FinanceError("Send a JSON object.");
    let result: unknown;
    switch (body.action) {
      case "contract": result = await setContract(id, user.id, body); break;
      case "fee": result = await addFee(id, user.id, body); break;
      case "fee-state": {
        const feeId = parseId(String(body.feeId));
        if (!feeId) throw new FinanceError("Fee ID is invalid.");
        result = await setFeeState(id, feeId, user.id, body.state as Parameters<typeof setFeeState>[3]); break;
      }
      case "charge": result = await addManualCharge(id, user.id, body); break;
      case "charge-void": {
        const chargeId = parseId(String(body.chargeId));
        if (!chargeId) throw new FinanceError("Charge ID is invalid.");
        result = await voidCharge(id, chargeId, user.id); break;
      }
      case "payment": result = await recordPayment(id, user.id, body); break;
      case "generate-recurring": result = await generateRecurringCharges(id, user.id, body.through); break;
      default: throw new FinanceError("Unknown finance action.");
    }
    return NextResponse.json(result, { headers: noStore });
  } catch (error) { return failed(error); }
}
