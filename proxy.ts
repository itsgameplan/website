import { NextResponse, type NextRequest } from "next/server";

/** "/" has no content of its own: send the visitor to their language (English unless the browser asks for Arabic). */
export function proxy(request: NextRequest) {
  const preferredLanguage = request.headers.get("accept-language")?.split(",")[0]?.trim().toLowerCase();
  const locale = preferredLanguage?.startsWith("ar") ? "ar" : "en";
  const response = NextResponse.redirect(new URL(`/${locale}`, request.url));
  // the answer depends on the browser's language, so caches must not share it across languages
  response.headers.set("Vary", "Accept-Language");
  return response;
}

export const config = { matcher: "/" };
