import type { MetadataRoute } from "next";
import { SITE_INDEXABLE, absoluteUrl } from "@/lib/seo/site";

/**
 * Crawler policy. Tokens and categories were checked against each vendor's own documentation on
 * 2026-12-12 (sources in docs/seo-geo/DECISIONS.md, D-004).
 *
 * Search and answer-engine crawlers may read every public page. Crawlers that collect content to
 * train models are a separate decision: with no approved company policy they stay disallowed.
 * Flip AI_TRAINING_POLICY to "allow" once management approves it.
 */
export const AI_TRAINING_POLICY: "allow" | "disallow" = "disallow";

/** Paths no crawler needs. Private areas are protected by sign-in, not by this list. */
export const DISALLOWED_PATHS = ["/api/"];

/** Search indexes and AI answer engines that cite their sources. */
export const SEARCH_CRAWLERS = [
  "Googlebot", "bingbot", "Applebot", "DuckDuckBot",
  "OAI-SearchBot", "ChatGPT-User",
  "Claude-SearchBot", "Claude-User",
  "PerplexityBot", "Perplexity-User",
  "Amzn-SearchBot", "meta-webindexer", "DuckAssistBot", "MistralAI-Index", "MistralAI-User",
];

/** Crawlers and control tokens whose documented purpose is model training. */
export const TRAINING_CRAWLERS = [
  "GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "CCBot",
  "meta-externalagent", "Amazonbot", "MistralAI-Training", "Bytespider",
];

export function robotsPolicy(indexable: boolean = SITE_INDEXABLE, training: "allow" | "disallow" = AI_TRAINING_POLICY): MetadataRoute.Robots {
  // staging and preview hosts are closed to every crawler
  if (!indexable) return { rules: [{ userAgent: "*", disallow: "/" }] };
  const open = { allow: "/", disallow: DISALLOWED_PATHS };
  const rules: MetadataRoute.Robots["rules"] = [
    { userAgent: "*", ...open },
    { userAgent: SEARCH_CRAWLERS, ...open },
  ];
  if (training === "disallow") rules.push({ userAgent: TRAINING_CRAWLERS, disallow: "/" });
  return { rules, sitemap: absoluteUrl("/sitemap.xml"), host: absoluteUrl("/").replace(/\/$/, "") };
}
