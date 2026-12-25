import type { Locale } from "@/i18n/translations";

/**
 * PLACEHOLDER copy, shared by the Marketing, Software and Operations pages (their names come from i18n/site-nav.ts).
 * When a page gets its real text: give it its own copy, add it to PUBLIC_PAGES (lib/seo/site.ts) and i18n/seo.ts,
 * and use pageMetadata in its page.tsx, so search engines may list it.
 */
type PlaceholderCopy = {
  tag: string; intro: string; cta: string;
  listTitle: string; list: { title: string; desc: string }[];
  moreTitle: string; more: string;
};

export const servicePlaceholder: Record<Locale, PlaceholderCopy> = {
  en: {
    tag: "WHAT WE DO",
    intro: "Placeholder text. A short introduction to this page goes here: what we do and who it is for.",
    cta: "START A CONVERSATION",
    listTitle: "OUR SERVICES",
    list: ["one", "two", "three", "four"].map((n) => ({ title: `Service ${n}`, desc: "Placeholder text. One or two sentences about this service go here." })),
    moreTitle: "HOW IT WORKS",
    more: "Placeholder text. A few sentences about how we work and what happens next go here.",
  },
  ar: {
    tag: "ما نقدّمه",
    intro: "نص مؤقت. تُكتب هنا مقدمة قصيرة لهذه الصفحة: ماذا نقدّم ولمن.",
    cta: "ابدأ المحادثة",
    listTitle: "خدماتنا",
    list: ["الأولى", "الثانية", "الثالثة", "الرابعة"].map((n) => ({ title: `الخدمة ${n}`, desc: "نص مؤقت. تُكتب هنا جملة أو جملتان عن هذه الخدمة." })),
    moreTitle: "كيف نعمل",
    more: "نص مؤقت. تُكتب هنا بضع جمل عن طريقة عملنا والخطوة التالية.",
  },
};
