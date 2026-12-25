import type { Locale } from "@/i18n/translations";
import type { PublicPage } from "@/lib/seo/site";

/**
 * Search titles and descriptions for the public pages. Each language is written for its own readers
 * (the Arabic is not a literal translation). Every claim here is also made on the page itself.
 */
export const seoCopy: Record<Locale, Record<PublicPage, { title: string; description: string; crumb: string }>> = {
  en: {
    home: {
      title: "Gameplan | Venture Building, Technology & Advisory",
      description: "Gameplan builds, backs and advises ambitious businesses across MENA through its Venture Program for founders and its Advisory practice for organisations.",
      crumb: "Home",
    },
    solutions: {
      title: "Build My Solution: Custom Apps, Data & Products | Gameplan",
      description: "Tell Gameplan what you need and its own team builds it around you: apps and platforms, data dashboards, products and brand, from the first brief to launch.",
      crumb: "Build My Solution",
    },
    verticals: {
      title: "Sport Verticals: Federations, Campaigns & Sponsorship | Gameplan",
      description: "Gameplan's heritage in sport: managing federations and institutions across MENA, sports election campaigns, specialist projects and athlete sponsorship.",
      crumb: "Our Verticals",
    },
    contact: {
      title: "Contact Gameplan | Start a Conversation",
      description: "Tell Gameplan about your idea, challenge or project. Reach the Venture Program and Advisory teams through the form or by email.",
      crumb: "Contact",
    },
  },
  ar: {
    home: {
      title: "جيم بلان | بناء المشاريع والتقنية والاستشارات",
      description: "جيم بلان تبني الشركات الطموحة وتدعمها وتقدّم لها الاستشارات في الشرق الأوسط وشمال أفريقيا، عبر برنامج المشاريع للمؤسسين وخدمات الاستشارات للمؤسسات.",
      crumb: "الرئيسية",
    },
    solutions: {
      title: "ابنِ حلّك: تطبيقات وبيانات ومنتجات مخصصة | جيم بلان",
      description: "أخبر جيم بلان بما تحتاجه وفريقها يبنيه لك: تطبيقات ومنصات ولوحات بيانات ومنتجات وعلامة تجارية، من الموجز الأول حتى الإطلاق والتشغيل.",
      crumb: "ابنِ حلّك",
    },
    verticals: {
      title: "قطاعاتنا الرياضية: الاتحادات والحملات والرعاية | جيم بلان",
      description: "إرث جيم بلان في الرياضة: إدارة الاتحادات والمؤسسات في الشرق الأوسط وشمال أفريقيا، والحملات الانتخابية الرياضية، والمشاريع المتخصصة ورعاية الرياضيين.",
      crumb: "قطاعات عملنا",
    },
    contact: {
      title: "تواصل مع جيم بلان | ابدأ المحادثة",
      description: "أخبرنا عن فكرتك أو تحديك أو مشروعك. تواصل مع فريقي برنامج المشاريع والاستشارات في جيم بلان عبر النموذج أو البريد الإلكتروني.",
      crumb: "تواصل معنا",
    },
  },
};
