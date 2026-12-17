import type { NextConfig } from "next";
import { NOINDEX_SOURCES, REDIRECTS } from "./lib/seo/redirects";

/** Private areas only: no framing by other sites, no guessing of file types, no internal addresses sent to other sites. */
const PRIVATE_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig: NextConfig = {
  // old addresses keep working: see lib/seo/redirects.ts
  async redirects() {
    return REDIRECTS;
  },
  // private areas never show up in search results (sign-in is what protects them)
  async headers() {
    return NOINDEX_SOURCES.map((source) => ({ source, headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, ...PRIVATE_HEADERS] }));
  },
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
