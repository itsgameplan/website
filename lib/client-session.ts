import "server-only";
import { cookies } from "next/headers";
import { CLIENT_COOKIE, sessionClient } from "@/lib/client-portal";

/** The signed-in client for a portal page, or null. Call inside a <Suspense> boundary (it reads cookies). */
export async function currentClient() {
  return sessionClient((await cookies()).get(CLIENT_COOKIE)?.value);
}
