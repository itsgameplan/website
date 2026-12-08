import { requestSync } from "@/lib/intelligence/mailbox";
import { AccessError } from "@/lib/intelligence/access";
import { readJson, withUser } from "@/lib/intelligence/http";

/** POST {mode: "incremental" | "historical" | "cancel"}: queues work; the worker does it in the background. */
export async function POST(req: Request) {
  return withUser(req, "gmail:sync", async (user) => {
    const { mode = "incremental" } = await readJson(req);
    if (mode !== "incremental" && mode !== "historical" && mode !== "cancel") throw new AccessError("Unknown sync mode.", 400);
    return requestSync(user, mode);
  }, { write: true, status: 202 });
}
