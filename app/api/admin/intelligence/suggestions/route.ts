import { listSuggestions } from "@/lib/intelligence/suggestions";
import { withUser } from "@/lib/intelligence/http";

const VIEWS = ["pending", "decisions", "follow_ups", "risks", "automatic", "scope", "duplicates", "all"] as const;
/** Suggestions across the projects the user can see (restricted financial items only with finance access). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const view = q.get("view");
  return withUser(req, "suggestions", (user) => listSuggestions(user, {
    projectId: q.get("projectId") || undefined, status: q.get("status") || undefined, type: q.get("type") || undefined,
    view: view && (VIEWS as readonly string[]).includes(view) ? (view as (typeof VIEWS)[number]) : undefined,
    limit: Number(q.get("limit")) || 50, offset: Number(q.get("offset")) || 0,
  }));
}
