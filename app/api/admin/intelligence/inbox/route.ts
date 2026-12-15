import { INBOX_STATES, listInbox, type InboxState } from "@/lib/intelligence/mailbox";
import { withUser } from "@/lib/intelligence/http";

/** The signed-in member's own synced threads (never anyone else's): ?state= (NEEDS = no decision yet), ?page=. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, raw = q.get("state") ?? "ALL";
  const state = (INBOX_STATES as readonly string[]).includes(raw) ? (raw as InboxState) : "ALL";
  return withUser(req, "inbox", (user) => listInbox(user, state, 50, Number(q.get("page")) || 1));
}
