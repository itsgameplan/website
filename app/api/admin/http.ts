import { NextResponse } from "next/server";
import { AdminError } from "@/lib/admins";
import { DemoError } from "@/lib/demos";
import { PermissionError } from "@/lib/permissions";

export const noStore = { "Cache-Control": "no-store" };
export const unauthorized = () => NextResponse.json({ error: "Unauthorized." }, { status: 401 });

/** Known errors become their own status + message; anything else is logged and becomes a 500. */
export function failure(err: unknown, where: string, fallback: string) {
  if (err instanceof AdminError || err instanceof DemoError || err instanceof PermissionError) return NextResponse.json({ error: err.message }, { status: err.status, headers: noStore });
  console.error(`[${where}]`, err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const idParam = (raw: string) => { const n = Number(raw); return Number.isInteger(n) && n > 0 ? n : null; };
