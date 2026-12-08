import { listInbox } from "@/lib/intelligence/mailbox";
import { withUser } from "@/lib/intelligence/http";

const STATES = ["UNASSIGNED", "SUGGESTED", "ASSIGNED", "IGNORED", "ALL"] as const;
/** The signed-in member's own synced threads (never anyone else's). */
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("state") ?? "ALL";
  const state = (STATES as readonly string[]).includes(raw) ? (raw as (typeof STATES)[number]) : "ALL";
  return withUser(req, "inbox", (user) => listInbox(user, state));
}
