import { integrationHealth, projectCosts } from "@/lib/intelligence/mailbox";
import { suggestionMetrics } from "@/lib/intelligence/suggestions";
import { AccessError } from "@/lib/intelligence/access";
import { isAdmin } from "@/lib/permissions";
import { withUser } from "@/lib/intelligence/http";

/** Admins: integration health, queue, AI spend and quality metrics. No mail content, no mailbox addresses. */
export async function GET(req: Request) {
  return withUser(req, "health", async (user) => {
    if (!isAdmin(user)) throw new AccessError("Admin access required.", 403);
    const [health, costs, metrics] = await Promise.all([integrationHealth(), projectCosts(), suggestionMetrics(user)]);
    return { ...health, costs, metrics };
  });
}
