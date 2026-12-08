import { startAuthorization } from "@/lib/intelligence/google-oauth";
import { withUser } from "@/lib/intelligence/http";

/** POST (same-origin): returns Google's consent URL for the signed-in member's own connection. */
export async function POST(req: Request) { return withUser(req, "gmail:connect", async (user) => ({ url: await startAuthorization(user.id, user.email) }), { write: true }); }
