import type { ThemePickerLabels } from "@/components/admin/theme-picker";
import type { NameLabels } from "@/components/ui/name-form";
import type { Locale } from "@/i18n/translations";

/**
 * Copy for the Client portal: the header button, the sign-in page (/en/client, /ar/client) and the
 * client's pages behind it. Review the Arabic before launch.
 */
export type ClientPortalCopy = {
  nav: string; tag: string; title: string; accent: string; intro: string;
  email: string; password: string; submit: string; checking: string;
  invalid: string; notYet: (when: string) => string; expired: string; limited: string; error: string;
  redirecting: string; until: (when: string) => string; help: string; signInTitle: string; toSite: string; language: string;
  // the side bar, the welcome and the sections
  menu: string; collapse: string; expand: string; locked: string; home: string; demos: string; development: string; intelligence: string; solutions: string;
  look: ThemePickerLabels; yourName: NameLabels;
  welcomeTo: string; portalName: string; skip: string; lockedNote: string; demoCount: (n: number) => string; projectCount: (n: number) => string; liveCount: (n: number) => string;
  demosIntro: string; noDemos: string; openFolder: string; emptyFolder: string; allDemos: string; moreDemos: string; more: (n: number) => string;
  developmentIntro: string; intelligenceIntro: string; solutionsIntro: string; live: string; building: string;
  pulse: string; steps: (n: number) => string; aiUsage: string; aiUsageNote: string; followProgress: string; nothingToOpen: string;
  // projects
  hello: (name: string) => string; dashIntro: string; signOut: string; yourProjects: string;
  yourDemos: string; openDemo: string; staging: string; production: string;
  progress: string; tasksDone: (done: number, total: number) => string; noTasks: string; due: (when: string) => string;
  nextMilestone: string; open: string; back: string;
  tabProgress: string; tabDiscussion: string; tabActivity: string;
  milestones: string; noMilestones: string; status: Record<string, string>; taskStatus: Record<string, string>;
  discussionIntro: string; write: string; send: string; sending: string; noComments: string; removed: string; edited: string; you: string; team: string;
  noActivity: string; actions: Record<string, string>; someone: string; signedOut: string;
  loadEarlier: string; loadingEarlier: string; loadFailed: string; retry: string;
};

export const clientPortal: Record<Locale, ClientPortalCopy> = {
  en: {
    nav: "CLIENT PORTAL",
    tag: "CLIENT PORTAL",
    title: "Your project,",
    accent: "in view.",
    intro: "Sign in with the email and password Gameplan sent you to open your demos, follow your project's progress and talk with the team.",
    email: "Email",
    password: "Password",
    submit: "Sign in",
    checking: "Checking…",
    invalid: "That email and password don't match a client login. Check the details you were sent and try again.",
    notYet: (when) => `Your access hasn't started yet. You can sign in from ${when}.`,
    expired: "Your access has ended. Get in touch if you need more time.",
    limited: "Too many attempts. Please wait a few minutes and try again.",
    error: "Something went wrong on our side. Please try again in a moment.",
    redirecting: "Signed in. Taking you there…",
    until: (when) => `Available until ${when}`,
    help: "No login yet? Ask your Gameplan contact, or write to",
    signInTitle: "Sign in", toSite: "Back to the website", language: "العربية",
    menu: "Client portal", collapse: "Collapse the menu", expand: "Expand the menu", locked: "Opens when a project is assigned to you",
    home: "Welcome", demos: "Demos", development: "Development progress", intelligence: "Intelligence monitoring", solutions: "My solutions",
    look: { button: "Change theme, background and display quality", theme: "Theme", background: "Background" },
    yourName: { title: "Your name", name: "Name", save: "Save name", saving: "Saving…", saved: "Your name is saved.", failed: "Could not save your name. Try again.", cancel: "Cancel" },
    welcomeTo: "Welcome to the", portalName: "Gameplan client portal", skip: "Skip",
    lockedNote: "You have access to demos for now. Development progress, Intelligence monitoring and My solutions open as soon as a project is assigned to you.",
    demoCount: (n) => (n === 1 ? "1 demo ready to open" : `${n} demos ready to open`), projectCount: (n) => (n === 1 ? "1 project" : `${n} projects`), liveCount: (n) => `${n} live`,
    demosIntro: "Prototypes the team has opened for you.", noDemos: "No demos are open for you right now.", openFolder: "Open folder", emptyFolder: "This folder is empty for now. New demos will appear here.",
    allDemos: "All demos", moreDemos: "More demos", more: (n) => `+${n} more`,
    developmentIntro: "Where each project stands, what comes next, and the conversation with the team.",
    intelligenceIntro: "Whether your solutions are live, and how much is happening on them.",
    solutionsIntro: "What we have built for you, with the links to open it.", live: "Live", building: "In development",
    pulse: "Team activity, last 30 days", steps: (n) => (n === 1 ? "1 update" : `${n} updates`),
    aiUsage: "AI usage", aiUsageNote: "Not connected yet. Usage figures will appear here once monitoring is switched on for this solution.",
    followProgress: "Follow progress", nothingToOpen: "Links appear here as soon as there is something to open.",
    hello: (name) => `Hello, ${name}`,
    dashIntro: "Everything about your project with Gameplan, in one place.",
    signOut: "Sign out",
    yourProjects: "Your projects",
    yourDemos: "Your demos",
    openDemo: "Open demo",
    staging: "Staging",
    production: "Live site",
    progress: "Progress",
    tasksDone: (done, total) => `${done} of ${total} tasks done`,
    noTasks: "Planning in progress",
    due: (when) => `Due ${when}`,
    nextMilestone: "Next milestone",
    open: "Open project",
    back: "All projects",
    tabProgress: "Progress",
    tabDiscussion: "Discussion",
    tabActivity: "Activity",
    milestones: "Milestones",
    noMilestones: "Milestones will appear here once they're planned.",
    status: { PLANNED: "Planned", ACTIVE: "In progress", REVIEW: "In review", ON_HOLD: "On hold", COMPLETED: "Completed", CANCELLED: "Cancelled" },
    taskStatus: { TODO: "To do", IN_PROGRESS: "In progress", BLOCKED: "Blocked", DONE: "Done" },
    discussionIntro: "Questions, feedback and updates between you and the Gameplan team.",
    write: "Write a message to the team…",
    send: "Send",
    sending: "Sending…",
    noComments: "No messages yet. Start the conversation.",
    removed: "This message was removed.",
    edited: "edited",
    you: "You",
    team: "Gameplan",
    noActivity: "No activity yet.",
    actions: {
      "project.created": "Project started", "project.updated": "Project details updated", "project.status_changed": "Project status changed", "project.completed": "Project completed",
      "milestone.created": "Milestone added", "milestone.updated": "Milestone updated", "milestone.deleted": "Milestone removed",
      "task.created": "Task added", "task.updated": "Task moved", "task.deleted": "Task removed", COMMENT_ADDED: "New message in the discussion",
    },
    someone: "Gameplan team",
    signedOut: "Your session has ended. Please sign in again.",
    loadEarlier: "Load earlier messages", loadingEarlier: "Loading…", loadFailed: "Could not load earlier messages. Please try again.", retry: "Try again",
  },
  ar: {
    nav: "بوابة العملاء",
    tag: "بوابة العملاء",
    title: "مشروعك،",
    accent: "أمام عينيك.",
    intro: "سجّل الدخول بالبريد الإلكتروني وكلمة المرور التي أرسلها لك فريق Gameplan لفتح عروضك ومتابعة تقدّم مشروعك والتواصل مع الفريق.",
    email: "البريد الإلكتروني",
    password: "كلمة المرور",
    submit: "تسجيل الدخول",
    checking: "جارٍ التحقق…",
    invalid: "البريد الإلكتروني وكلمة المرور لا يطابقان أي حساب عميل. تحقّق من البيانات المرسلة إليك وحاول مرة أخرى.",
    notYet: (when) => `لم يبدأ وصولك بعد. يمكنك تسجيل الدخول ابتداءً من ${when}.`,
    expired: "انتهت مدة وصولك. تواصل معنا إن احتجت إلى وقت إضافي.",
    limited: "محاولات كثيرة. يُرجى الانتظار بضع دقائق ثم المحاولة مجددًا.",
    error: "حدث خطأ من جهتنا. يُرجى المحاولة بعد قليل.",
    redirecting: "تم تسجيل الدخول. جارٍ نقلك…",
    until: (when) => `متاح حتى ${when}`,
    help: "لا تملك بيانات دخول؟ اسأل جهة اتصالك في Gameplan أو راسلنا على",
    signInTitle: "تسجيل الدخول", toSite: "العودة إلى الموقع", language: "English",
    menu: "بوابة العملاء", collapse: "طيّ القائمة", expand: "توسيع القائمة", locked: "يُفتح عند إسناد مشروع إليك",
    home: "الترحيب", demos: "العروض", development: "تقدّم التطوير", intelligence: "مراقبة الذكاء", solutions: "حلولي",
    look: { button: "تغيير المظهر والخلفية وجودة العرض", theme: "المظهر", background: "الخلفية", names: { default: "Gameplan", ocean: "المحيط الأزرق", gold: "البطل الذهبي", mono: "أحادي كلاسيكي", neon: "خطوط نيون", ribbon: "شريط زجاجي", dunes: "كثبان ورقية", prism: "أهرامات المنشور", void: "فراغ أسود" },
      quality: { title: "جودة العرض", using: "التلقائي يستخدم «{tier}» على هذا الجهاز.", names: { auto: "تلقائي", high: "عالية", medium: "متوازنة", low: "خفيفة" }, hints: { high: "كل المؤثرات", medium: "بلا ضبابية أو حركة متكررة", low: "الأسرع، بأقل المؤثرات" } } },
    yourName: { title: "اسمك", name: "الاسم", save: "حفظ الاسم", saving: "جارٍ الحفظ…", saved: "تم حفظ اسمك.", failed: "تعذّر حفظ اسمك. حاول مرة أخرى.", cancel: "إلغاء" },
    welcomeTo: "مرحبًا بك في", portalName: "بوابة عملاء Gameplan", skip: "تخطٍّ",
    lockedNote: "يمكنك حاليًا الوصول إلى العروض. تُفتح أقسام تقدّم التطوير ومراقبة الذكاء وحلولي فور إسناد مشروع إليك.",
    demoCount: (n) => `العروض الجاهزة: ${n}`, projectCount: (n) => `المشاريع: ${n}`, liveCount: (n) => `المباشر: ${n}`,
    demosIntro: "نماذج أولية فتحها لك الفريق.", noDemos: "لا توجد عروض مفتوحة لك حاليًا.", openFolder: "فتح المجلد", emptyFolder: "هذا المجلد فارغ حاليًا. ستظهر العروض الجديدة هنا.",
    allDemos: "كل العروض", moreDemos: "عروض أخرى", more: (n) => `+${n}`,
    developmentIntro: "وضع كل مشروع، وما الخطوة التالية، والحوار مع الفريق.",
    intelligenceIntro: "هل حلولك مباشرة، وما حجم العمل الجاري عليها.",
    solutionsIntro: "ما بنيناه لك، مع روابط فتحه.", live: "مباشر", building: "قيد التطوير",
    pulse: "نشاط الفريق خلال آخر 30 يومًا", steps: (n) => `التحديثات: ${n}`,
    aiUsage: "استخدام الذكاء الاصطناعي", aiUsageNote: "غير متصل بعد. ستظهر أرقام الاستخدام هنا عند تفعيل المراقبة لهذا الحل.",
    followProgress: "متابعة التقدّم", nothingToOpen: "ستظهر الروابط هنا فور توفّر ما يمكن فتحه.",
    hello: (name) => `أهلًا، ${name}`,
    dashIntro: "كل ما يخص مشروعك مع Gameplan في مكان واحد.",
    signOut: "تسجيل الخروج",
    yourProjects: "مشاريعك",
    yourDemos: "عروضك",
    openDemo: "فتح العرض",
    staging: "النسخة التجريبية",
    production: "الموقع المباشر",
    progress: "التقدّم",
    tasksDone: (done, total) => `${done} من ${total} مهام مكتملة`,
    noTasks: "التخطيط جارٍ",
    due: (when) => `موعد التسليم ${when}`,
    nextMilestone: "المرحلة التالية",
    open: "فتح المشروع",
    back: "كل المشاريع",
    tabProgress: "التقدّم",
    tabDiscussion: "النقاش",
    tabActivity: "سجل النشاط",
    milestones: "المراحل",
    noMilestones: "ستظهر المراحل هنا بعد التخطيط لها.",
    status: { PLANNED: "مخطّط", ACTIVE: "قيد التنفيذ", REVIEW: "قيد المراجعة", ON_HOLD: "متوقف مؤقتًا", COMPLETED: "مكتمل", CANCELLED: "ملغى" },
    taskStatus: { TODO: "للتنفيذ", IN_PROGRESS: "قيد التنفيذ", BLOCKED: "متعثّر", DONE: "مكتمل" },
    discussionIntro: "أسئلة وملاحظات وتحديثات بينك وبين فريق Gameplan.",
    write: "اكتب رسالة إلى الفريق…",
    send: "إرسال",
    sending: "جارٍ الإرسال…",
    noComments: "لا توجد رسائل بعد. ابدأ المحادثة.",
    removed: "حُذفت هذه الرسالة.",
    edited: "معدّلة",
    you: "أنت",
    team: "Gameplan",
    noActivity: "لا يوجد نشاط بعد.",
    actions: {
      "project.created": "بدأ المشروع", "project.updated": "تم تحديث تفاصيل المشروع", "project.status_changed": "تغيّرت حالة المشروع", "project.completed": "اكتمل المشروع",
      "milestone.created": "أُضيفت مرحلة", "milestone.updated": "تم تحديث مرحلة", "milestone.deleted": "أُزيلت مرحلة",
      "task.created": "أُضيفت مهمة", "task.updated": "تم نقل مهمة", "task.deleted": "أُزيلت مهمة", COMMENT_ADDED: "رسالة جديدة في النقاش",
    },
    someone: "فريق Gameplan",
    signedOut: "انتهت جلستك. يُرجى تسجيل الدخول مجددًا.",
    loadEarlier: "تحميل الرسائل الأقدم", loadingEarlier: "جارٍ التحميل…", loadFailed: "تعذّر تحميل الرسائل الأقدم. يُرجى المحاولة مرة أخرى.", retry: "إعادة المحاولة",
  },
};
