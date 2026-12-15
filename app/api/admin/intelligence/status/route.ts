import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/permissions";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { errorResponse, noStore } from "@/lib/intelligence/http";

/**
 * Which parts of Project Intelligence are switched on, for navigation and the Settings → Integrations tab.
 * Works while the feature is off (unlike the other intelligence routes). Members get on/off only; admins
 * also get the names (never the values) of missing environment variables and whether the migration ran.
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser(req.headers);
    const f = intelligenceFlags();
    const base = {
      enabled: f.projectIntelligence,
      gmail: f.gmail,
      ai: f.claude,
      aiMode: f.claudeLive ? "live" : f.mockAi && f.claude ? "mock" : "off",
      emailProcessing: f.claudeEmailProcessing,
      suggestions: f.suggestions,
      summaries: f.summaries,
      push: f.gmailPush,
      send: f.gmailSend,
    };
    if (!isAdmin(user)) return NextResponse.json({ ...base, admin: false }, { headers: noStore });
    const env = (n: string) => Boolean(process.env[n]?.trim());
    const on = (n: string) => (process.env[n] ?? "").trim().toLowerCase() === "true";
    const missing = [
      ...["PROJECT_INTELLIGENCE_ENABLED", "GMAIL_INTEGRATION_ENABLED", "CLAUDE_INTELLIGENCE_ENABLED", "AI_PROJECT_SUGGESTIONS_ENABLED"].filter((n) => !on(n)),
      ...(on("GMAIL_INTEGRATION_ENABLED") ? ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REDIRECT_URI", "INTELLIGENCE_TOKEN_ENCRYPTION_KEY"].filter((n) => !env(n)) : []),
      ...(on("CLAUDE_INTELLIGENCE_ENABLED") && !f.mockAi ? ["ANTHROPIC_API_KEY", "ANTHROPIC_FAST_MODEL", "ANTHROPIC_REASONING_MODEL"].filter((n) => !env(n)) : []),
    ];
    let migrated: boolean | null = null;
    try {
      const { rows } = await pool.query<{ ok: boolean }>(`SELECT to_regclass('public.ai_project_suggestion') IS NOT NULL AND to_regclass('public.ai_budget_reservation') IS NOT NULL AS ok`);
      migrated = Boolean(rows[0]?.ok);
    } catch { migrated = null; }
    return NextResponse.json({ ...base, admin: true, missing, migrated }, { headers: noStore });
  } catch (error) {
    return errorResponse(error, "status");
  }
}
