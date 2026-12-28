import { locales, type Locale } from "@/i18n/translations";

/**
 * Single source of truth for the public site: its origin, the company profile used by metadata and
 * structured data, and the list of public pages. Positioning follows the owner's current direction.
 */
export const PRODUCTION_ORIGIN = "https://www.itsgameplan.com";

/** The canonical origin. Override with NEXT_PUBLIC_SITE_URL on staging or preview hosts. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || PRODUCTION_ORIGIN).replace(/\/+$/, "");

/** Search engines may index the site only on the production origin; any other host is closed to crawlers. */
export const SITE_INDEXABLE = SITE_URL === PRODUCTION_ORIGIN;

export const COMPANY = {
  name: "Gameplan",
  nameAr: "جيم بلان",
  email: "marketing@itsgameplan.com",
  logo: "/icon-512.png",
  socialImage: { path: "/og-image.png", width: 1200, height: 630 },
  /** official profiles, as linked from the site footer */
  sameAs: ["https://www.instagram.com/gameeplan/", "https://www.linkedin.com/company/gameeplan/"],
  description: {
    en: "Gameplan builds custom AI software and AI-powered marketing engines for companies across industries. It advises established businesses on modernising operations and technology, with the goal of reducing costs and increasing output.",
    ar: "تبني جيم بلان برمجيات مخصصة مدعومة بالذكاء الاصطناعي وأنظمة تسويق للشركات في قطاعات مختلفة. وتقدّم استشارات للشركات القائمة لتحديث العمليات والتقنية بهدف خفض التكاليف وزيادة الإنتاج.",
  },
  areaServed: { en: "Middle East and North Africa", ar: "الشرق الأوسط وشمال أفريقيا" },
  /** what the company helps with, for search engines */
  expertise: {
    en: ["Custom AI software", "AI-powered marketing", "Business modernisation", "Operations advisory", "Technology advisory", "Data & dashboards"],
    ar: ["برمجيات ذكاء اصطناعي مخصصة", "التسويق المدعوم بالذكاء الاصطناعي", "تحديث الشركات", "استشارات العمليات", "استشارات التقنية", "البيانات ولوحات المتابعة"],
  },
  /** companies shown as examples of Gameplan's work; no ownership claim is made */
  workExamples: [
    { name: "Momentum", url: "https://momentumhydrate.com/" },
    { name: "ASL", url: "https://aslbullion.com/" },
    { name: "Cairo Tech" },
  ],
} as const;

/** Every public page that has its own URL in both languages. */
export const PUBLIC_PAGES = {
  home: { slug: "", lastModified: "2026-12-12", priority: 1 },
  verticals: { slug: "verticals", lastModified: "2026-12-12", priority: 0.7 },
  contact: { slug: "contact", lastModified: "2026-12-12", priority: 0.6 },
} as const;
export type PublicPage = keyof typeof PUBLIC_PAGES;
export const publicPages = Object.keys(PUBLIC_PAGES) as PublicPage[];

/** /en, /ar/contact … */
export const localePath = (locale: Locale, page: PublicPage) => `/${locale}${PUBLIC_PAGES[page].slug ? `/${PUBLIC_PAGES[page].slug}` : ""}`;
export const absoluteUrl = (path: string) => `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
export const pageUrl = (locale: Locale, page: PublicPage) => absoluteUrl(localePath(locale, page));

/** The language used for x-default (the site has no language-neutral pages below "/"). */
export const DEFAULT_LOCALE: Locale = "en";

/** hreflang map shared by <head> and the sitemap: every language plus x-default. */
export function languageAlternates(page: PublicPage): Record<string, string> {
  const map: Record<string, string> = {};
  for (const l of locales) map[l] = pageUrl(l, page);
  map["x-default"] = pageUrl(DEFAULT_LOCALE, page);
  return map;
}
