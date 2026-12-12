import type { Metadata } from "next";
import { seoCopy } from "@/i18n/seo";
import { locales, type Locale } from "@/i18n/translations";
import { COMPANY, SITE_INDEXABLE, SITE_URL, absoluteUrl, languageAlternates, pageUrl, type PublicPage } from "@/lib/seo/site";

const OG_LOCALE: Record<Locale, string> = { en: "en_US", ar: "ar_AR" };

/** Robots directives for a page nobody should find through search (sign-in pages, private areas). */
export const NOINDEX: Metadata["robots"] = { index: false, follow: false };

/**
 * The complete <head> metadata of one public page: localized title and description, a self-referencing
 * canonical, reciprocal hreflang (with x-default), Open Graph and Twitter cards.
 */
export function pageMetadata(locale: Locale, page: PublicPage): Metadata {
  const { title, description } = seoCopy[locale][page];
  const url = pageUrl(locale, page);
  const image = { url: absoluteUrl(COMPANY.socialImage.path), width: COMPANY.socialImage.width, height: COMPANY.socialImage.height, alt: COMPANY.name };
  return {
    metadataBase: new URL(SITE_URL),
    title: { absolute: title },
    description,
    alternates: { canonical: url, languages: languageAlternates(page) },
    openGraph: {
      type: "website",
      url,
      siteName: COMPANY.name,
      title,
      description,
      locale: OG_LOCALE[locale],
      alternateLocale: locales.filter((l) => l !== locale).map((l) => OG_LOCALE[l]),
      images: [image],
    },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
    robots: SITE_INDEXABLE ? { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } : NOINDEX,
  };
}
