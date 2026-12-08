import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser, PermissionError, assertSameOrigin } from "@/lib/permissions";

const noStore = { "Cache-Control": "no-store" };
const fail = (error: unknown) => {
  if (!(error instanceof PermissionError)) console.error("[api/admin/notifications]", error);
  return NextResponse.json({ error: error instanceof PermissionError ? error.message : "Could not load notifications." }, { status: error instanceof PermissionError ? error.status : 500 });
};

/** GET: the latest 100 notifications + unread count. GET ?count=1: only the unread count (the side panel badge). */
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req.headers);
    const unread = prisma.project_notification.count({ where: { user_id: user.id, read_at: null } });
    if (req.nextUrl.searchParams.get("count")) return NextResponse.json({ unread: await unread }, { headers: noStore });
    const [items, count] = await Promise.all([
      prisma.project_notification.findMany({
        where: { user_id: user.id }, orderBy: { created_at: "desc" }, take: 100,
        select: { id: true, kind: true, title: true, href: true, read_at: true, created_at: true },
      }),
      unread,
    ]);
    return NextResponse.json({ notifications: items.map((n) => ({ ...n, id: String(n.id) })), unread: count }, { headers: noStore });
  } catch (error) { return fail(error); }
}

/** PATCH {id?}: mark one notification (or all) as read. */
export async function PATCH(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireUser(req.headers);
    const input = await req.json();
    if (input.id && !/^[1-9]\d*$/.test(String(input.id))) return NextResponse.json({ error: "Invalid notification ID." }, { status: 400 });
    await prisma.project_notification.updateMany({ where: { user_id: user.id, read_at: null, ...(input.id ? { id: BigInt(input.id) } : {}) }, data: { read_at: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (error) { return fail(error); }
}
