import { NextResponse, type NextRequest } from "next/server";
import { assertSameOrigin, PermissionError, requireFinanceAccess } from "@/lib/permissions";
import { FinanceError, setContract } from "@/lib/finance";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const id = Number((await params).id);
    if (!Number.isSafeInteger(id) || id < 1) throw new FinanceError("Project not found.", 404);
    const user = await requireFinanceAccess(req.headers, String(id));
    if (user.role === "PROJECT_MANAGER") throw new PermissionError("Finance edit access required.", 403);
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new FinanceError("Send a JSON object.");
    return NextResponse.json(await setContract(id, user.id, input), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof FinanceError || error instanceof PermissionError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[contract-update]", error);
    return NextResponse.json({ error: "Could not update contract." }, { status: 500 });
  }
}
