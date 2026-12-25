import type { Locale } from "@/i18n/translations";

/** Copy for the contact page, around its form (i18n/brief-forms.ts). Review the Arabic before launch. */
export const contactCopy: Record<Locale, { tag: string; directTitle: string; directDesc: string }> = {
  en: { tag: "CONTACT US", directTitle: "PREFER TO WRITE IT YOURSELF?", directDesc: "Email us directly at" },
  ar: { tag: "تواصل معنا", directTitle: "تفضّل الكتابة بنفسك؟", directDesc: "راسلنا مباشرة على" },
};
