import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { CLIENT_COOKIE, sessionViewer } from "@/lib/client-portal";

/** Whoever is signed in to the portal (a client, or a demo guest), or null; read once per request. Call inside a <Suspense> boundary (it reads cookies). */
export const currentViewer = cache(async () => sessionViewer((await cookies()).get(CLIENT_COOKIE)?.value));
