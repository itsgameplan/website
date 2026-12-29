import type { Chapter, Locale } from "@/i18n/translations";

/** Where every form and contact link sends email. */
export const CONTACT_EMAIL = "marketing@itsgameplan.com";

/**
 * Forms are delivered to CONTACT_EMAIL by Web3Forms. The access key is set in the
 * NEXT_PUBLIC_WEB3FORMS_KEY environment variable (.env.local locally, the host's env settings in production).
 */
export const WEB3FORMS_ENDPOINT = "https://api.web3forms.com/submit";
export const WEB3FORMS_KEY = process.env.NEXT_PUBLIC_WEB3FORMS_KEY ?? "";

/** What we do, one page each (components/service-page.tsx). */
export const SERVICE_PAGES = ["marketing", "software", "operations"] as const;
export type ServicePage = (typeof SERVICE_PAGES)[number];

export type SitePage = ServicePage | "portfolio" | "contact" | "verticals" | "client";
const PAGE_SLUGS: Record<SitePage, string> = { marketing: "marketing", software: "software", operations: "operations", portfolio: "portfolio", contact: "contact", verticals: "verticals", client: "client" };

/** The standalone pages, e.g. /en/marketing, /ar/contact. */
export const pagePath = (locale: Locale, page: SitePage) => `/${locale}/${PAGE_SLUGS[page]}`;

/** The chapters that are on the portfolio; the others are on the home page. */
export const PORTFOLIO_CHAPTERS: readonly Chapter[] = ["ventures", "advisory", "momentum", "about"];
export const chapterPath = (locale: Locale, id: Chapter) => id === "home" ? `/${locale}` : `${PORTFOLIO_CHAPTERS.includes(id) ? pagePath(locale, "portfolio") : `/${locale}`}#${id}`;
