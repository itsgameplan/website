import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { visibleNotifications } from "@/lib/admin-data";
import { requireUser, PermissionError, assertSameOrigin } from "@/lib/permissions";

const noStore = { "Cache-Control": "no-store" };

const fail = (error: unknown) => {
  if (!(error instanceof PermissionError)) console.error("[api/admin/notifications]", error);
  return NextResponse.json({ error: error instanceof PermissionError ? error.message : "Could not load notifications." }, { status: error instanceof PermissionError ? error.status : 500 });
};

/**
 * GET: the user's unseen notifications only (newest 100), the unread count, and the same notifications
 * grouped by kind for the bell's summary ("6 new tasks, 2 new messages").
 * GET ?count=1: only the unread count (the side panel badge).
 * Seen notifications are never sent again: once read they drop off the list.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req.headers);
    const where = visibleNotifications(user);
    if (req.nextUrl.searchParams.get("count")) return NextResponse.json({ unread: await prisma.project_notification.count({ where }) }, { headers: noStore });
    const [items, unread, grouped] = await Promise.all([
      prisma.project_notification.findMany({ where, orderBy: { created_at: "desc" }, take: 100, select: { id: true, kind: true, title: true, href: true, created_at: true } }),
      prisma.project_notification.count({ where }),
      prisma.project_notification.groupBy({ by: ["kind"], where, _count: { _all: true }, _max: { created_at: true } }),
    ]);
    const notifications = items.map((n) => ({ ...n, id: String(n.id), created_at: n.created_at.toISOString() }));
    const groups = grouped
      .map((g) => ({ kind: g.kind, count: g._count._all, href: notifications.find((n) => n.kind === g.kind)?.href ?? "/admin/notifications", latest: g._max.created_at?.toISOString() ?? null }))
      .sort((a, b) => b.count - a.count);
    return NextResponse.json({ notifications, unread, groups, through: notifications[0]?.created_at ?? null }, { headers: noStore });
  } catch (error) { return fail(error); }
}

/** PATCH {id}: mark one notification as seen. PATCH {through}: mark what was unseen when the list was read (its `through`), not what came in since. */
export async function PATCH(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireUser(req.headers);
    const input = await req.json().catch(() => ({}));
    if (input.id && !/^[1-9]\d*$/.test(String(input.id))) return NextResponse.json({ error: "Invalid notification ID." }, { status: 400 });
    const through = input.through ? new Date(String(input.through)) : null;
    if (through && Number.isNaN(through.getTime())) return NextResponse.json({ error: "Invalid time." }, { status: 400 });
    // times are kept to the microsecond and sent to the millisecond, so the newest one shown is included
    const { count } = await prisma.project_notification.updateMany({ where: { ...visibleNotifications(user), ...(input.id ? { id: BigInt(input.id) } : {}), ...(through ? { created_at: { lt: new Date(through.getTime() + 1) } } : {}) }, data: { read_at: new Date() } });
    const unread = await prisma.project_notification.count({ where: visibleNotifications(user) });
    return NextResponse.json({ ok: true, marked: count, unread }, { headers: noStore });
  } catch (error) { return fail(error); }
}
