/**
 * Permanent redirects for addresses that no longer exist. Each one goes straight to its final URL
 * (no chains). Evidence for every row is in docs/seo-geo/REDIRECT_MAP.md.
 */
export type RedirectRule = { source: string; destination: string; permanent: true };

export const REDIRECTS: RedirectRule[] = [
  // the demo sign-in became the client portal: keep old links (and bookmarks) working
  { source: "/:lang(en|ar)/demo", destination: "/:lang/client", permanent: true },
  // current pages requested without a language
  { source: "/venture-program", destination: "/en/venture-program", permanent: true },
  { source: "/advisory", destination: "/en/advisory", permanent: true },
  { source: "/verticals", destination: "/en/verticals", permanent: true },
  { source: "/client", destination: "/en/client", permanent: true },
  { source: "/contact", destination: "/en/contact", permanent: true },
  // Nothing is redirected for the previous website: it was a single page with no inner addresses
  // (/services, /company and /case-studies never existed there), so those stay honest 404s.
];

/** Private areas: sign-in protects them; this header keeps their addresses out of search results. */
export const NOINDEX_SOURCES = ["/admin", "/admin/:path*", "/api/:path*", "/:lang(en|ar)/client", "/:lang(en|ar)/client/:path*"];
