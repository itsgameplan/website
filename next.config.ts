import type { NextConfig } from "next";
import { NOINDEX_SOURCES, REDIRECTS } from "./lib/seo/redirects";

const nextConfig: NextConfig = {
  // old addresses keep working: see lib/seo/redirects.ts
  async redirects() {
    return REDIRECTS;
  },
  // private areas never show up in search results (sign-in is what protects them)
  async headers() {
    return NOINDEX_SOURCES.map((source) => ({ source, headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }));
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
