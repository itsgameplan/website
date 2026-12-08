import { connectionStatus, updatePreferences } from "@/lib/intelligence/mailbox";
import { disconnect } from "@/lib/intelligence/google-oauth";
import { readJson, withUser } from "@/lib/intelligence/http";

/** The member's own Gmail connection: status + sync preferences. Never returns tokens. */
export async function GET(req: Request) { return withUser(req, "gmail", (user) => connectionStatus(user)); }
export async function PATCH(req: Request) { return withUser(req, "gmail", async (user) => ({ preferences: await updatePreferences(user, await readJson(req)) }), { write: true }); }
/** DELETE ?deleteData=1 also deletes every synced message from this mailbox. */
export async function DELETE(req: Request) {
  return withUser(req, "gmail", (user) => disconnect(user.id, new URL(req.url).searchParams.get("deleteData") === "1"), { write: true });
}
