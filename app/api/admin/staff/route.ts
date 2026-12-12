import { NextResponse, type NextRequest } from "next/server";
import { requireUser, PermissionError } from "@/lib/permissions";
import { pool } from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req.headers);
    if (!["OWNER", "ADMIN", "PROJECT_MANAGER"].includes(user.role)) throw new PermissionError("Staff access required.", 403);
    const { rows } = await pool.query<{ id: string; name: string; email: string; role: string }>(`SELECT u.id,u.name,u.email,r.role FROM "user" u JOIN app_user_role r ON r.user_id=u.id WHERE r.disabled_at IS NULL ORDER BY u.name`);
    return NextResponse.json({ members: rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load staff." }, { status: error instanceof PermissionError ? error.status : 500, headers: { "Cache-Control": "no-store" } });
  }
}
