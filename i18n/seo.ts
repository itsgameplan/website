import type { Locale } from "@/i18n/translations";
import type { PublicPage } from "@/lib/seo/site";

/**
 * Search titles and descriptions for the public pages. Each language is written for its own readers
 * (the Arabic is not a literal translation). Every claim here is also made on the page itself.
 */
export const seoCopy: Record<Locale, Record<PublicPage, { title: string; description: string; crumb: string }>> = {
  en: {
    home: {
      title: "Gameplan | Custom AI Software, Marketing & Advisory",
      description: "Gameplan builds custom AI software and marketing engines for companies across industries, and advises established businesses on modernising operations and technology.",
      crumb: "Home",
    },
    verticals: {
      title: "Sport Programmes, Campaigns & Sponsorship | Gameplan",
      description: "Explore Gameplan's work with sports federations and institutions across MENA, election campaigns, specialist projects and athlete sponsorship.",
      crumb: "Our Work in Sport",
    },
    contact: {
      title: "Contact Gameplan | Start a Conversation",
      description: "Tell Gameplan what you want to build, what you've tried and where you need help. Choose a topic in the contact form or send your brief by email.",
      crumb: "Contact",
    },
  },
  ar: {
    home: {
      title: "جيم بلان | برمجيات ذكاء اصطناعي وتسويق واستشارات",
      description: "تبني جيم بلان برمجيات ذكاء اصطناعي وأنظمة تسويق مخصصة لشركات في قطاعات مختلفة، وتساعد الشركات القائمة على تحديث عملياتها وتقنياتها.",
      crumb: "الرئيسية",
    },
    verticals: {
      title: "البرامج والحملات والرعاية الرياضية | جيم بلان",
      description: "تعرّف على عمل جيم بلان مع الاتحادات والمؤسسات الرياضية في المنطقة، والحملات الانتخابية والمشاريع المتخصصة ورعاية الرياضيين.",
      crumb: "عملنا في الرياضة",
    },
    contact: {
      title: "تواصل مع جيم بلان | ابدأ المحادثة",
      description: "أخبر جيم بلان بما تريد بناءه، وما جرّبته، وأين تحتاج إلى المساعدة. اختر موضوعاً في نموذج التواصل أو أرسل موجزك بالبريد الإلكتروني.",
      crumb: "تواصل معنا",
    },
  },
};
