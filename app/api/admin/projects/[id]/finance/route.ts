import { NextResponse, type NextRequest } from "next/server";
import { requireFinanceAccess, assertSameOrigin, PermissionError } from "@/lib/permissions";
import { deleteFinancePart, FinanceError, getProjectFinance, saveFinance } from "@/lib/finance";

const noStore = { "Cache-Control": "no-store" };
const parseId = (raw: string) => { const id = Number(raw); return Number.isSafeInteger(id) && id > 0 ? id : null; };
function failed(error: unknown) {
  if (error instanceof FinanceError || error instanceof PermissionError) return NextResponse.json({ error: error.message }, { status: error.status, headers: noStore });
  console.error("[project-finance]", error);
  return NextResponse.json({ error: "Could not update project finance." }, { status: 500, headers: noStore });
}
/** Finance editors only: owners, admins and finance (project managers with the finance grant may only read). */
async function editor(req: NextRequest, id: number) {
  assertSameOrigin(req);
  const user = await requireFinanceAccess(req.headers, String(id));
  if (user.role === "PROJECT_MANAGER") throw new PermissionError("Finance edit access required.", 403);
  return user;
}

/** GET: the contract, subscription, derived totals, instalment schedule and recent collection changes. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: noStore });
  try {
    await requireFinanceAccess(req.headers, String(id));
    return NextResponse.json(await getProjectFinance(id), { headers: noStore });
  } catch (error) { return failed(error); }
}

/** PATCH {valueMinor?, currency?, plan?, instalments?, startDate?, collectedMinor?, monthlyMinor?, subscriptionStart?, notes?} */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: noStore });
  try {
    const user = await editor(req, id);
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new FinanceError("Send a JSON object.");
    await saveFinance(id, user.id, body);
    return NextResponse.json(await getProjectFinance(id), { headers: noStore });
  } catch (error) { return failed(error); }
}

/** DELETE ?part=contract|subscription */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: noStore });
  try {
    const user = await editor(req, id);
    await deleteFinancePart(id, user.id, req.nextUrl.searchParams.get("part"));
    return NextResponse.json(await getProjectFinance(id), { headers: noStore });
  } catch (error) { return failed(error); }
}
