import type { Locale } from "@/i18n/translations";

/**
 * Click-to-compose forms. Each question's picks are turned into a sentence with its
 * template ("{x}" = the picks, joined naturally), and the sentences become the email body.
 */
export type BriefKind = "contact";

export type BriefChoice = { id: string; label: string; say?: string };
export type BriefGroup = {
  id: string;
  label: string;
  multi?: boolean;
  /** "{x}" is replaced by the picked choices */
  template: string;
  /** English: use the label in lower case inside the sentence (unless the choice has its own `say`) */
  lower?: boolean;
  choices: BriefChoice[];
};

export type BriefCopy = {
  title: string;
  accent: string;
  intro: string;
  subject: string;
  groups: BriefGroup[];
  /** choice ids (any group) that reveal the phone field */
  phoneFor?: string[];
};

export type BriefUi = {
  yourMessage: string;
  to: string;
  subjectLabel: string;
  name: string;
  namePh: string;
  company: string;
  companyPh: string;
  email: string;
  emailPh: string;
  phone: string;
  phonePh: string;
  notes: string;
  notesPh: string;
  optional: string;
  pickMany: string;
  pickOne: string;
  send: string;
  sending: string;
  copy: string;
  copied: string;
  reset: string;
  edited: string;
  needName: string;
  needPick: string;
  needEmail: string;
  badEmail: string;
  errorBody: string;
  sendAnother: string;
  sentTitle: string;
  sentBody: string;
  hello: string;
  iAm: (name: string, company: string) => string;
  replyTo: (email: string, phone: string) => string;
  thanks: string;
  and: string;
  sep: string;
  placeholder: string;
  stepAbout: string;
  stepPick: string;
};

export const briefForms: Record<Locale, { ui: BriefUi } & Record<BriefKind, BriefCopy>> = {
  en: {
    ui: {
      yourMessage: "YOUR MESSAGE",
      to: "To",
      subjectLabel: "Subject",
      name: "Your name",
      namePh: "First and last name",
      company: "Company or team",
      companyPh: "Where you work",
      email: "Your email",
      emailPh: "you@company.com",
      phone: "Phone number",
      phonePh: "+971 …",
      notes: "Anything else?",
      notesPh: "A line or two about what you're working on",
      optional: "optional",
      pickMany: "pick any",
      pickOne: "pick one",
      send: "SEND",
      sending: "SENDING…",
      copy: "COPY MESSAGE",
      copied: "COPIED",
      reset: "Rewrite from my picks",
      edited: "You've edited the message — your picks won't overwrite it.",
      needName: "Add your name so we know who to reply to.",
      needPick: "Pick at least one option, or write a note.",
      needEmail: "Add your email so we can reply.",
      badEmail: "That email doesn't look right. Please check it.",
      errorBody: "Sorry, your message didn't go through. Your answers are still here, so please try again, or email us at",
      sendAnother: "SEND ANOTHER MESSAGE",
      sentTitle: "Thank you. Your message is on its way.",
      sentBody: "We've received it and will reply to you soon at",
      hello: "Hi Gameplan team,",
      iAm: (name, company) => `I'm ${name}${company ? ` from ${company}` : ""}.`,
      replyTo: (email, phone) => [email && `Email: ${email}`, phone && `Phone: ${phone}`].filter(Boolean).join("\n"),
      thanks: "Thanks,",
      and: "and",
      sep: ", ",
      placeholder: "Your message writes itself here as you pick options on the right.",
      stepAbout: "ABOUT YOU",
      stepPick: "PICK WHAT FITS",
    },
    contact: {
      title: "WHAT ARE YOU",
      accent: "WORKING ON?",
      intro: "Tell us what needs to work better in your software, marketing or operations. Pick a topic and add a note below.",
      subject: "Hello from the Gameplan website",
      phoneFor: ["call", "whatsapp"],
      groups: [
        {
          id: "topic", label: "What's it about?", template: "I'm getting in touch about {x}.",
          choices: [
            { id: "software", label: "Custom AI software", say: "custom AI software" }, { id: "marketing", label: "AI marketing engine", say: "an AI-powered marketing engine" },
            { id: "advisory", label: "Operations & tech advisory", say: "operations and technology advisory" }, { id: "partner", label: "Partnership", say: "a partnership" }, { id: "press", label: "Press", say: "a press enquiry" },
            { id: "careers", label: "Careers", say: "working at Gameplan" }, { id: "other", label: "Something else", say: "something else" },
          ],
        },
        {
          id: "reply", label: "How should we reply?", template: "The best way to reach me is {x}.",
          choices: [{ id: "email", label: "Email", say: "email" }, { id: "call", label: "Phone call", say: "a phone call" }, { id: "whatsapp", label: "WhatsApp", say: "WhatsApp" }],
        },
      ],
    },
  },
  ar: {
    ui: {
      yourMessage: "رسالتك",
      to: "إلى",
      subjectLabel: "الموضوع",
      name: "اسمك",
      namePh: "الاسم الكامل",
      company: "الشركة أو الفريق",
      companyPh: "جهة عملك",
      email: "بريدك الإلكتروني",
      emailPh: "you@company.com",
      phone: "رقم الهاتف",
      phonePh: "+971 …",
      notes: "هل من شيء آخر؟",
      notesPh: "سطر أو سطران عمّا تعمل عليه",
      optional: "اختياري",
      pickMany: "اختر ما يناسب",
      pickOne: "اختر واحداً",
      send: "إرسال",
      sending: "جارٍ الإرسال…",
      copy: "انسخ الرسالة",
      copied: "تم النسخ",
      reset: "أعد الكتابة من اختياراتي",
      edited: "عدّلت الرسالة بنفسك، ولن تغيّرها اختياراتك.",
      needName: "أضف اسمك لنعرف لمن نرد.",
      needPick: "اختر خياراً واحداً على الأقل أو اكتب ملاحظة.",
      needEmail: "أضف بريدك الإلكتروني لنتمكن من الرد عليك.",
      badEmail: "يبدو أن البريد الإلكتروني غير صحيح. يرجى التحقق منه.",
      errorBody: "عذراً، لم تُرسل رسالتك. إجاباتك ما زالت هنا، فحاول مرة أخرى أو راسلنا على",
      sendAnother: "أرسل رسالة أخرى",
      sentTitle: "شكراً لك. رسالتك في طريقها إلينا.",
      sentBody: "استلمناها وسنرد عليك قريباً على",
      hello: "مرحباً فريق جيم بلان،",
      iAm: (name, company) => `أنا ${name}${company ? ` من ${company}` : ""}.`,
      replyTo: (email, phone) => [email && `البريد: ${email}`, phone && `الهاتف: ${phone}`].filter(Boolean).join("\n"),
      thanks: "شكراً،",
      and: "و",
      sep: "، ",
      placeholder: "تُكتب رسالتك هنا تلقائياً كلما اخترت من الخيارات.",
      stepAbout: "عنك",
      stepPick: "اختر ما يناسبك",
    },
    contact: {
      title: "على ماذا",
      accent: "تعمل؟",
      intro: "أخبرنا بما يحتاج إلى تطوير في برمجياتك أو تسويقك أو عملياتك. اختر موضوعاً وأضف ملاحظة أدناه.",
      subject: "مرحباً من موقع جيم بلان",
      phoneFor: ["call", "whatsapp"],
      groups: [
        {
          id: "topic", label: "ما الموضوع؟", template: "أتواصل معكم بخصوص {x}.",
          choices: [
            { id: "software", label: "برمجيات ذكاء اصطناعي مخصصة", say: "برمجيات ذكاء اصطناعي مخصصة" }, { id: "marketing", label: "نظام تسويق مدعوم بالذكاء الاصطناعي", say: "نظام تسويق مدعوم بالذكاء الاصطناعي" },
            { id: "advisory", label: "استشارات العمليات والتقنية", say: "استشارات العمليات والتقنية" }, { id: "partner", label: "شراكة", say: "شراكة" }, { id: "press", label: "الصحافة", say: "استفسار صحفي" },
            { id: "careers", label: "الوظائف", say: "العمل في جيم بلان" }, { id: "other", label: "أمر آخر", say: "أمر آخر" },
          ],
        },
        {
          id: "reply", label: "كيف نرد عليك؟", template: "أفضل طريقة للتواصل معي هي {x}.",
          choices: [{ id: "email", label: "البريد", say: "البريد الإلكتروني" }, { id: "call", label: "مكالمة", say: "مكالمة هاتفية" }, { id: "whatsapp", label: "واتساب", say: "واتساب" }],
        },
      ],
    },
  },
};
