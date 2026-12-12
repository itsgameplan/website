import type { MetadataRoute } from "next";
import { locales } from "@/i18n/translations";
import { PUBLIC_PAGES, SITE_INDEXABLE, languageAlternates, pageUrl, publicPages } from "@/lib/seo/site";

/** One entry per public page and language, each listing its language alternates. Nothing on a non-production host. */
export function sitemapEntries(indexable: boolean = SITE_INDEXABLE): MetadataRoute.Sitemap {
  if (!indexable) return [];
  return publicPages.flatMap((page) => locales.map((locale) => ({
    url: pageUrl(locale, page),
    lastModified: PUBLIC_PAGES[page].lastModified,
    priority: PUBLIC_PAGES[page].priority,
    alternates: { languages: languageAlternates(page) },
  })));
}
