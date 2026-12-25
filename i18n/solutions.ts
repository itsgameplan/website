import type { Locale } from "@/i18n/translations";

/**
 * Copy for "Build my solution": a first, text-only version. Review the Arabic before launch.
 */
type SolutionsCopy = {
  tag: string; title: string; accent: string; intro: string; cta: string;
  listTitle: string; list: { title: string; desc: string }[];
  howTitle: string; how: string;
};

export const solutions: Record<Locale, SolutionsCopy> = {
  en: {
    tag: "CUSTOM SOLUTIONS",
    title: "BUILD MY",
    accent: "SOLUTION.",
    intro: "Tell us what you need and our own team builds it around you: apps, platforms, data and products, from the first brief to the day it runs.",
    cta: "START A CONVERSATION",
    listTitle: "WHAT WE CAN BUILD",
    list: [
      { title: "Apps & platforms", desc: "Fan and member apps, ticketing, membership and e-commerce, built and run by our own team." },
      { title: "Data & dashboards", desc: "Reporting and dashboards that help you know your audience and act on it." },
      { title: "Products", desc: "Product development, packaging and manufacturing, from formula to shelf." },
      { title: "Brand & content", desc: "Identity, campaigns and content that sound like you." },
    ],
    howTitle: "HOW IT WORKS",
    how: "It starts with a brief: the goal, the constraints and what success looks like. Then one clear plan with a timeline and a budget. Our team builds it, runs it and keeps improving it with you.",
  },
  ar: {
    tag: "حلول مخصصة",
    title: "ابنِ",
    accent: "حلّك.",
    intro: "أخبرنا بما تحتاجه، وفريقنا يبنيه لك: تطبيقات ومنصات وبيانات ومنتجات، من الموجز الأول حتى يوم التشغيل.",
    cta: "ابدأ المحادثة",
    listTitle: "ما الذي يمكننا بناؤه",
    list: [
      { title: "التطبيقات والمنصات", desc: "تطبيقات الجماهير والأعضاء، والتذاكر والعضوية والتجارة الإلكترونية، يبنيها ويشغّلها فريقنا." },
      { title: "البيانات ولوحات المتابعة", desc: "تقارير ولوحات بيانات تساعدك على معرفة جمهورك والتصرّف بناءً على ذلك." },
      { title: "المنتجات", desc: "تطوير المنتج والتغليف والتصنيع، من التركيبة إلى الرف." },
      { title: "العلامة والمحتوى", desc: "هوية وحملات ومحتوى يشبهك." },
    ],
    howTitle: "كيف نعمل",
    how: "نبدأ بموجز يوضح الهدف والقيود وشكل النجاح، ثم خطة واحدة واضحة بجدول زمني وميزانية. بعدها يبنيها فريقنا ويشغّلها ويطوّرها معك باستمرار.",
  },
};
