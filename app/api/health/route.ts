import { connection, NextResponse, type NextRequest } from "next/server";

/**
 * For the host. `/api/health`: the server answers; it leaves the database alone, so frequent checks don't keep a sleeping
 * database awake. `/api/health?database=1`: also asks the database, 503 when it doesn't answer. Says nothing else.
 */
export async function GET(request: NextRequest) {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  if (request.nextUrl.searchParams.get("database") !== "1") return NextResponse.json({ ok: true }, { headers });
  try {
    const { pool } = await import("@/lib/db");
    await pool.query("SELECT 1");
    return NextResponse.json({ ok: true, database: true }, { headers });
  } catch (error) {
    console.error("[health] database:", error instanceof Error ? error.name : "error");
    return NextResponse.json({ ok: false, database: false }, { status: 503, headers });
  }
}
