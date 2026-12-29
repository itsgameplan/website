import type { Locale } from "@/i18n/translations";
import type { SitePage } from "@/lib/site-links";

/** Labels of the public site's navigation bar (components/site-nav.tsx). */
type SiteNavCopy = { name: string; toHome: string; open: string; close: string; solutions: string; pages: Record<"home" | Exclude<SitePage, "verticals">, string> };

export const siteNav: Record<Locale, SiteNavCopy> = {
  en: {
    name: "Gameplan", toHome: "Gameplan, home", open: "Open the menu", close: "Close the menu", solutions: "Solutions",
    pages: { home: "Home", marketing: "Marketing Engines", software: "AI Transformations", operations: "Operation Management", portfolio: "Our Portfolio", contact: "Contact", client: "Client portal" },
  },
  ar: {
    name: "جيم بلان", toHome: "جيم بلان، الرئيسية", open: "افتح القائمة", close: "أغلق القائمة", solutions: "الحلول",
    pages: { home: "الرئيسية", marketing: "محركات التسويق", software: "التحوّل بالذكاء الاصطناعي", operations: "إدارة العمليات", portfolio: "أعمالنا", contact: "تواصل معنا", client: "بوابة العملاء" },
  },
};
