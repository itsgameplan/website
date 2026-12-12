import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // the demo sign-in became the client portal: keep old links (and bookmarks) working
  async redirects() {
    return [{ source: "/:lang(en|ar)/demo", destination: "/:lang/client", permanent: true }];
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
