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
    venture: {
      title: "Venture Program for Founders | Gameplan",
      description: "Capital, services or both in exchange for equity. Gameplan's Venture Program backs founders with product, packaging, tech, manufacturing and brand support.",
      crumb: "Venture Program",
    },
    advisory: {
      title: "Advisory: Strategy, Product & Tech, Partnerships | Gameplan",
      description: "Gameplan Advisory runs strategy, product and tech, brand, partnerships and events end to end for institutions, companies and sports federations.",
      crumb: "Advisory",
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
    venture: {
      title: "برنامج المشاريع للمؤسسين | جيم بلان",
      description: "تمويل أو خدمات أو كلاهما مقابل حصة. برنامج المشاريع من جيم بلان يدعم المؤسسين في تطوير المنتج والتغليف والتقنية والتصنيع وبناء العلامة التجارية.",
      crumb: "برنامج المشاريع",
    },
    advisory: {
      title: "الاستشارات: الاستراتيجية والتقنية والشراكات | جيم بلان",
      description: "استشارات جيم بلان تدير الاستراتيجية والمنتج والتقنية والعلامة والشراكات والفعاليات من البداية إلى النهاية للمؤسسات والشركات والاتحادات الرياضية.",
      crumb: "الاستشارات",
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
