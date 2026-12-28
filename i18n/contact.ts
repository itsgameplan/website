import type { Locale } from "@/i18n/translations";

/** Copy for the contact page, around its form (i18n/brief-forms.ts). */
export const contactCopy: Record<Locale, { tag: string; directTitle: string; directDesc: string }> = {
  en: { tag: "CONTACT US", directTitle: "SEND YOUR OWN BRIEF", directDesc: "Email your brief directly to" },
  ar: { tag: "تواصل معنا", directTitle: "أرسل موجزك مباشرة", directDesc: "راسلنا بموجز مشروعك على" },
};
