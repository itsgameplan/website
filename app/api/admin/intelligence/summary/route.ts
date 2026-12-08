import { intelligenceSummary } from "@/lib/intelligence/mailbox";
import { AccessError, isId } from "@/lib/intelligence/access";
import { withUser } from "@/lib/intelligence/http";

/** Compact, permission-scoped counts for the dashboard and project overview. */
export async function GET(req: Request) {
  const projectId = new URL(req.url).searchParams.get("projectId") || undefined;
  return withUser(req, "summary", async (user) => {
    if (projectId && !isId(projectId)) throw new AccessError("Project not found.", 404);
    return { summary: await intelligenceSummary(user, projectId) };
  });
}
