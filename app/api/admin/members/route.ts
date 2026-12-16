import { NextResponse, type NextRequest } from "next/server";
import { adminSession, createAdmin, EMAIL_RE, listAdmins } from "@/lib/admins";
import { failure, noStore, str, unauthorized } from "../http";
import { assertSameOrigin, type AppRole } from "@/lib/permissions";

/** GET: every admin. POST {name, email}: a new admin with a random first password (in the response, once). */
export async function GET(req: NextRequest) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try {
    return NextResponse.json({ members: await listAdmins() }, { headers: noStore });
  } catch (err) { return failure(err, "api/admin/members", "Could not load the admins."); }
}

export async function POST(req: NextRequest) {
  const session = await adminSession(req.headers);
  if (!session) return unauthorized();
  try { assertSameOrigin(req); } catch (err) { return failure(err, "api/admin/members", "Invalid request."); }
  const body = await req.json().catch(() => null);
  const name = str(body?.name, 120);
  const email = str(body?.email, 254).toLowerCase();
  const role = body?.role ?? "ADMIN";
  if (!["OWNER", "ADMIN", "PROJECT_MANAGER", "MEMBER", "FINANCE", "SALES"].includes(role)) return NextResponse.json({ error: "Invalid role." }, { status: 400 });
  if (!name) return NextResponse.json({ error: "Name is required." }, { status: 400 });
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
  try {
    return NextResponse.json(await createAdmin(name, email, role as AppRole, session.user), { status: 201, headers: noStore });
  } catch (err) { return failure(err, "api/admin/members", "Could not create the admin."); }
}
