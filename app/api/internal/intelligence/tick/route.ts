import { NextResponse } from "next/server";
import { runWorker } from "@/lib/intelligence/worker";
import { hostingFlags } from "@/lib/hosting/config";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { safeEqual } from "@/lib/intelligence/crypto";

export const maxDuration = 60;

/**
 * Cron entry point for hosts without a background worker: POST with `Authorization: Bearer $INTELLIGENCE_CRON_SECRET`.
 * Runs queued jobs for up to ~45 seconds. Returns counts only.
 */
export async function POST(req: Request) {
  const secret = process.env.INTELLIGENCE_CRON_SECRET;
  const given = /^Bearer\s+(.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  if (!secret || secret.length < 32 || !safeEqual(given, secret)) return new NextResponse(null, { status: 401 });
  if (!intelligenceFlags().projectIntelligence && !hostingFlags().enabled) return NextResponse.json({ processed: 0, disabled: true });
  return NextResponse.json(await runWorker({ budgetMs: 45_000, maxJobs: 100 }), { headers: { "Cache-Control": "no-store" } });
}
