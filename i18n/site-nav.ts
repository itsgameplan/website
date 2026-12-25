import type { Locale } from "@/i18n/translations";
import type { SitePage } from "@/lib/site-links";

/** Labels of the public site's navigation bar (components/site-nav.tsx). Review the Arabic before launch. */
type SiteNavCopy = { name: string; toHome: string; open: string; close: string; pages: Record<"home" | Exclude<SitePage, "verticals">, string> };

export const siteNav: Record<Locale, SiteNavCopy> = {
  en: {
    name: "Gameplan", toHome: "Gameplan, home", open: "Open the menu", close: "Close the menu",
    pages: { home: "Home", solutions: "Build my solution", marketing: "Marketing", software: "Software", operations: "Operations", contact: "Contact", client: "Client portal" },
  },
  ar: {
    name: "جيم بلان", toHome: "جيم بلان، الرئيسية", open: "افتح القائمة", close: "أغلق القائمة",
    pages: { home: "الرئيسية", solutions: "ابنِ حلّك", marketing: "التسويق", software: "البرمجيات", operations: "العمليات", contact: "تواصل معنا", client: "بوابة العملاء" },
  },
};
