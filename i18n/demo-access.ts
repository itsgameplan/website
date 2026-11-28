import type { Locale } from "@/i18n/translations";

/** Copy for the Access Demo link and the guest sign-in page (/en/demo, /ar/demo). Review the Arabic before launch. */
export type DemoAccessCopy = {
  nav: string; tag: string; title: string; accent: string; intro: string;
  email: string; password: string; submit: string; checking: string;
  invalid: string; notYet: (when: string) => string; expired: string; limited: string; error: string;
  redirecting: string; choose: string; open: string; until: (when: string) => string; other: string; help: string;
};

export const demoAccess: Record<Locale, DemoAccessCopy> = {
  en: {
    nav: "ACCESS DEMO",
    tag: "PRIVATE DEMOS",
    title: "Access your",
    accent: "demo.",
    intro: "Sign in with the email and password Gameplan sent you. You'll go straight to the demo prepared for you.",
    email: "Email",
    password: "Password",
    submit: "Access demo",
    checking: "Checking…",
    invalid: "That email and password don't match a demo login. Check the details you were sent and try again.",
    notYet: (when) => `Your access hasn't started yet. You can sign in from ${when}.`,
    expired: "Your access to this demo has ended. Get in touch if you need more time.",
    limited: "Too many attempts. Please wait a few minutes and try again.",
    error: "Something went wrong on our side. Please try again in a moment.",
    redirecting: "Signed in. Taking you to your demo…",
    choose: "You have access to more than one demo. Pick one:",
    open: "Open demo",
    until: (when) => `Available until ${when}`,
    other: "Sign in with different details",
    help: "No login yet? Ask your Gameplan contact, or write to",
  },
  ar: {
    nav: "الدخول إلى العرض",
    tag: "عروض خاصة",
    title: "ادخل إلى",
    accent: "عرضك.",
    intro: "سجّل الدخول بالبريد الإلكتروني وكلمة المرور التي أرسلها لك فريق Gameplan، وستنتقل مباشرة إلى العرض المُعدّ لك.",
    email: "البريد الإلكتروني",
    password: "كلمة المرور",
    submit: "الدخول إلى العرض",
    checking: "جارٍ التحقق…",
    invalid: "البريد الإلكتروني وكلمة المرور لا يطابقان أي حساب عرض. تحقّق من البيانات المرسلة إليك وحاول مرة أخرى.",
    notYet: (when) => `لم يبدأ وصولك بعد. يمكنك تسجيل الدخول ابتداءً من ${when}.`,
    expired: "انتهت مدة وصولك إلى هذا العرض. تواصل معنا إن احتجت إلى وقت إضافي.",
    limited: "محاولات كثيرة. يُرجى الانتظار بضع دقائق ثم المحاولة مجددًا.",
    error: "حدث خطأ من جهتنا. يُرجى المحاولة بعد قليل.",
    redirecting: "تم تسجيل الدخول. جارٍ نقلك إلى العرض…",
    choose: "لديك صلاحية الوصول إلى أكثر من عرض. اختر واحدًا:",
    open: "فتح العرض",
    until: (when) => `متاح حتى ${when}`,
    other: "تسجيل الدخول ببيانات أخرى",
    help: "لا تملك بيانات دخول؟ اسأل جهة اتصالك في Gameplan أو راسلنا على",
  },
};
