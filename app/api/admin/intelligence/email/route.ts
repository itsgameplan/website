import { emailInbox, EMAIL_VIEWS, type EmailView } from "@/lib/intelligence/email-inbox";
import { withUser } from "@/lib/intelligence/http";

/**
 * Messages → Email: the signed-in member's own synced Gmail threads (never anyone else's), filtered by
 * ?view=inbox|all|done, ?domain=, ?approved=1 (approved domains only), ?project=<id>|none, ?q=, ?page=.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const view = q.get("view");
  return withUser(req, "email", (user) => emailInbox(user, {
    view: (EMAIL_VIEWS as readonly string[]).includes(view ?? "") ? (view as EmailView) : "inbox",
    domain: q.get("domain") ?? "", approvedOnly: q.get("approved") === "1", project: q.get("project") ?? "", q: q.get("q") ?? "", page: Number(q.get("page")) || 1,
  }));
}
