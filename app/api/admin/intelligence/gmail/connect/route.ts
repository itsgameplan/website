import { startAuthorization } from "@/lib/intelligence/google-oauth";
import { readJson, withUser } from "@/lib/intelligence/http";

/**
 * POST (same-origin): returns Google's consent URL for the signed-in member's own connection.
 * Body (optional): { send: true, returnTo: "/admin" } (the Messages page) also asks for gmail.send, for replies the member sends.
 */
export async function POST(req: Request) {
  return withUser(req, "gmail:connect", async (user) => {
    const body = await readJson(req, 2_000);
    const returnTo = typeof body.returnTo === "string" ? body.returnTo : undefined;
    return { url: await startAuthorization(user.id, user.email, { send: body.send === true, returnTo }) };
  }, { write: true });
}
