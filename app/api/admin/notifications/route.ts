import { NextResponse, type NextRequest } from "next/server";
import { pool } from "@/lib/db";
import { requireUser, PermissionError, assertSameOrigin } from "@/lib/permissions";
import { notifications } from "@/lib/collaboration";
const fail = (error: unknown) => NextResponse.json({ error: error instanceof PermissionError ? error.message : "Could not load notifications." }, { status: error instanceof PermissionError ? error.status : 500 });
export async function GET(req: NextRequest) { try { const user = await requireUser(req.headers); const items = await notifications(user.id); return NextResponse.json({ notifications: items, unread: items.filter((item: Record<string, unknown>) => !item.read_at).length }, { headers: { "Cache-Control": "no-store" } }); } catch (error) { return fail(error); } }
export async function PATCH(req: NextRequest) { try { assertSameOrigin(req); const user = await requireUser(req.headers); const input = await req.json(); if (input.id && !/^[1-9]\d*$/.test(String(input.id))) return NextResponse.json({ error: "Invalid notification ID." }, { status: 400 }); await pool.query(`UPDATE project_notification SET read_at=now() WHERE user_id=$1 AND read_at IS NULL AND ($2::bigint IS NULL OR id=$2)`, [user.id, input.id || null]); return NextResponse.json({ ok: true }); } catch (error) { return fail(error); } }
