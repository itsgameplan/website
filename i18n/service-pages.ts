import type { ArtWords } from "@/components/ui/equalizer-art";
import type { Locale } from "@/i18n/translations";
import type { ServicePage } from "@/lib/site-links";

type ServiceCopy = {
  tag: string; title: string; intro: string; cta: string;
  listTitle: string; list: { title: string; desc: string }[];
  moreTitle: string; more: string;
};

/** Not on a page at the moment: /operations ends with its palm (operationsEnd). The plain layout of a service page, aligned with the current Gameplan positioning. /software and /marketing have sections of their own, further down. */
export const serviceCopy: Record<Locale, Record<Exclude<ServicePage, "software" | "marketing">, ServiceCopy>> = {
  en: {
    operations: {
      tag: "OPERATIONS & TECHNOLOGY ADVISORY", title: "MODERNISE HOW YOUR COMPANY RUNS.",
      intro: "We advise established companies on updating operations and technology. We look for work that takes too much time or costs too much, then help teams decide what to change.",
      cta: "DISCUSS YOUR OPERATIONS", listTitle: "WHAT WE WORK ON",
      list: [
        { title: "Process review", desc: "Find repeated steps, delays and handovers that cost the team time." },
        { title: "Technology planning", desc: "Decide which systems to improve, connect or replace." },
        { title: "Cost & output", desc: "Set measurable goals for reducing costs and increasing output before changes begin." },
        { title: "Delivery support", desc: "Agree owners and stages so the modernisation plan can move into practice." },
      ],
      moreTitle: "START WITH THE CURRENT PROCESS", more: "Show us how the work runs today, where it slows down and which costs matter most to shareholders. We can discuss the changes worth testing first.",
    },
  },
  ar: {
    operations: {
      tag: "استشارات العمليات والتقنية", title: "حدّث طريقة عمل شركتك.",
      intro: "نقدّم استشارات للشركات القائمة لتحديث عملياتها وتقنياتها. نبحث عن الأعمال التي تستهلك وقتاً أو تكلفة أكبر من اللازم، ثم نساعد الفرق على تحديد ما ينبغي تغييره.",
      cta: "ناقش عمليات شركتك", listTitle: "ما الذي نعمل عليه",
      list: [
        { title: "مراجعة العمليات", desc: "نحدّد الخطوات المكررة والتأخير ونقاط التسليم التي تستهلك وقت الفريق." },
        { title: "تخطيط التقنية", desc: "نقرّر معك أي الأنظمة يحتاج إلى تطوير أو ربط أو استبدال." },
        { title: "التكلفة والإنتاج", desc: "نضع أهدافاً قابلة للقياس لخفض التكلفة وزيادة الإنتاج قبل البدء بالتغيير." },
        { title: "دعم التنفيذ", desc: "نحدّد المسؤوليات والمراحل لنقل خطة التحديث إلى التطبيق." },
      ],
      moreTitle: "ابدأ بطريقة العمل الحالية", more: "أرنا كيف يسير العمل اليوم، وأين يتباطأ، وما التكاليف الأهم للمساهمين. ثم نناقش التغييرات التي تستحق الاختبار أولاً.",
    },
  },
};

/**
 * How many already use AI, by industry. Every figure is from the survey named in `source`; check it there before changing it.
 * `who` says exactly whom the survey counted, because the surveys do not measure the same thing.
 */
export const ADOPTION = [
  { id: "education", percent: 95, url: "https://www.hepi.ac.uk/reports/student-generative-ai-survey-2026/" },
  { id: "finance", percent: 86, url: "https://www.bankofengland.co.uk/report/2026/artificial-intelligence-in-uk-financial-services-2026" },
  { id: "healthcare", percent: 81, url: "https://www.ama-assn.org/press-center/ama-press-releases/ama-ai-usage-among-doctors-doubles-confidence-technology-grows" },
  { id: "legal", percent: 79, url: "https://www.clio.com/about/press/the-science-behind-smarter-law-clios-2025-legal-trends-report-reveals-how-technology-is-rewiring-the-way-lawyers-work/" },
  { id: "manufacturing", percent: 72, url: "https://www.parsec-corp.com/blog/the-road-to-ai-where-manufacturing-stands" },
] as const;
export type Industry = (typeof ADOPTION)[number]["id"];

export const adoptionCopy: Record<Locale, { label: string; title: string; source: string; industries: Record<Industry, { name: string; who: string; source: string }> }> = {
  en: {
    label: "AI adoption across industries", title: "THE WORLD IS ADOPTING AI FASTER THAN YOU THINK", source: "Source",
    industries: {
      education: { name: "Education", who: "of UK undergraduates use AI", source: "HEPI, 2026" },
      finance: { name: "Finance", who: "of UK financial firms surveyed use AI", source: "Bank of England & FCA, 2026" },
      healthcare: { name: "Healthcare", who: "of US physicians use AI in their practice", source: "AMA, 2026" },
      legal: { name: "Legal", who: "of legal professionals use AI", source: "Clio, 2025" },
      manufacturing: { name: "Manufacturing", who: "of manufacturers surveyed use AI", source: "Parsec, 2026" },
    },
  },
  ar: {
    label: "استخدام الذكاء الاصطناعي في القطاعات", title: "العالم يتبنّى الذكاء الاصطناعي أسرع مما تظن", source: "المصدر",
    industries: {
      education: { name: "التعليم", who: "من طلاب الجامعات في بريطانيا يستخدمونه", source: "HEPI، 2026" },
      finance: { name: "المال", who: "من الشركات المالية البريطانية المشاركة في الاستطلاع تستخدمه", source: "بنك إنجلترا وFCA، 2026" },
      healthcare: { name: "الرعاية الصحية", who: "من أطباء أمريكا يستخدمونه في عملهم", source: "AMA، 2026" },
      legal: { name: "القانون", who: "من العاملين في القانون يستخدمونه", source: "Clio، 2025" },
      manufacturing: { name: "التصنيع", who: "من المصنّعين المشاركين في الاستطلاع يستخدمونه", source: "Parsec، 2026" },
    },
  },
};

/** What AI can take on. Each point has its cartoon, in the same order, in components/ui/equalizer-art.tsx; `art` is the lettering in them. */
export const equalizerCopy: Record<Locale, { title: string; points: { title: string; desc: string }[]; art: ArtWords }> = {
  en: {
    title: "THE GREAT EQUALIZER",
    points: [
      { title: "Entire departments run by AI, with one human supervisor", desc: "AI can draft the documents, answer the email, post to Instagram, update the website and file the reports. One person sets the direction, checks the work and makes the decisions." },
      { title: "Superior memory and reasoning", desc: "Give it years of contracts, reports, messages and figures. It reads through quantities no team could get to, then hands you the one page you need." },
      { title: "An employee that never sleeps or gets tired", desc: "With the right systems built around your business, AI keeps working 24 hours a day, 7 days a week. Orders, replies and reports are ready when you wake up." },
      { title: "Learns and adapts to human behaviour", desc: "AI studies what people watch, share and talk about across social media. It spots a trend as it starts and helps you publish while it is still rising, faster than anyone could by hand." },
      { title: "Faster than a human mind can comprehend", desc: "Paperwork, research, marketing plans and trend reports that take people days or weeks can be finished in minutes." },
    ],
    art: { bubble: ["HERE IS EVERYTHING", "YOU NEED TO KNOW"], tools: ["WORD", "EMAIL", "INSTAGRAM", "WEB", "REPORTS", "CALENDAR"], trend: "#TREND", done: "DONE" },
  },
  ar: {
    title: "فرص متكافئة للجميع",
    points: [
      { title: "أقسام كاملة يديرها الذكاء الاصطناعي بإشراف شخص واحد", desc: "يكتب المستندات ويردّ على البريد وينشر على إنستغرام ويحدّث الموقع ويجهّز التقارير. ويتولّى شخص واحد تحديد الاتجاه ومراجعة العمل واتخاذ القرار." },
      { title: "ذاكرة واستنتاج يفوقان المعتاد", desc: "أعطه سنوات من العقود والتقارير والرسائل والأرقام. يقرأ كميات لا يستطيع أي فريق الوصول إليها، ثم يسلّمك الصفحة الواحدة التي تحتاجها." },
      { title: "موظف لا ينام ولا يتعب", desc: "عندما تُبنى الأنظمة المناسبة حول عملك، يواصل الذكاء الاصطناعي العمل على مدار الساعة طوال أيام الأسبوع. وتجد الطلبات والردود والتقارير جاهزة عندما تستيقظ." },
      { title: "يتعلّم سلوك الناس ويتكيّف معه", desc: "يدرس ما يشاهده الناس ويشاركونه ويتحدثون عنه على مواقع التواصل. يلتقط الموضوع الرائج من بدايته ويساعدك على النشر وهو في صعود، أسرع مما يمكن إنجازه يدوياً." },
      { title: "أسرع مما يستوعبه العقل البشري", desc: "الأعمال الورقية والأبحاث وخطط التسويق وتقارير الموضوعات الرائجة التي تستغرق أياماً أو أسابيع يمكن إنجازها في دقائق." },
    ],
    art: { bubble: ["هذا كل ما تحتاج", "إلى معرفته"], tools: ["WORD", "البريد", "إنستغرام", "الموقع", "التقارير", "التقويم"], trend: "رائج#", done: "تمّ" },
  },
};

export type Department = "marketing" | "social" | "sales" | "finance" | "support" | "operations";
/** The AI at work, wired to every department (components/sections/integrate-section.tsx). The messages are examples, and are labelled as such on the page. */
export const integrateCopy: Record<Locale, { title: string; why: string; example: string; departments: Record<Department, string>; messages: { from: Department; text: string }[] }> = {
  en: {
    title: "The time to integrate AI into your business is now",
    why: "Other companies have already started. Every week of reports, replies and follow-ups done by hand is a week your team could have spent on customers. Start with one department, then connect the next.",
    example: "Example messages",
    departments: { marketing: "Marketing", social: "Social media", sales: "Sales", finance: "Finance", support: "Support", operations: "Operations" },
    messages: [
      { from: "marketing", text: "Here is the full marketing report." },
      { from: "social", text: "I have uploaded this week's social media content." },
      { from: "marketing", text: "Performance has increased by 20%." },
      { from: "sales", text: "Contacting the sales team to improve their performance." },
      { from: "finance", text: "This month's invoices are ready for you to approve." },
      { from: "support", text: "Every customer message has a reply. Two need your decision." },
      { from: "operations", text: "Stock is running low. I have drafted the purchase order." },
    ],
  },
  ar: {
    title: "حان الوقت لدمج الذكاء الاصطناعي في أعمالك",
    why: "بدأت شركات أخرى بالفعل. كل أسبوع يمضي في إعداد التقارير والردود والمتابعة يدوياً هو أسبوع كان يمكن لفريقك أن يخصّصه للعملاء. ابدأ بقسم واحد، ثم اربط القسم التالي.",
    example: "رسائل توضيحية",
    departments: { marketing: "التسويق", social: "التواصل الاجتماعي", sales: "المبيعات", finance: "المالية", support: "خدمة العملاء", operations: "العمليات" },
    messages: [
      { from: "marketing", text: "إليك تقرير التسويق الكامل." },
      { from: "social", text: "نشرتُ محتوى هذا الأسبوع على مواقع التواصل." },
      { from: "marketing", text: "ارتفع الأداء بنسبة 20%." },
      { from: "sales", text: "أتواصل مع فريق المبيعات لتحسين أدائه." },
      { from: "finance", text: "فواتير هذا الشهر جاهزة لاعتمادك." },
      { from: "support", text: "تم الرد على جميع رسائل العملاء، واثنتان تحتاجان إلى قرارك." },
      { from: "operations", text: "المخزون ينخفض. أعددتُ مسودة أمر الشراء." },
    ],
  },
};

/** The white room at the end of the scroll on /software (components/sections/finale-section.tsx). */
export const finaleCopy: Record<Locale, { waiting: string; title: string; cta: string }> = {
  en: { waiting: "YOUR AI IS WAITING", title: "START BUILDING YOUR SYSTEM NOW", cta: "Discuss my workflow" },
  ar: { waiting: "ذكاؤك الاصطناعي في انتظارك", title: "ابدأ ببناء نظامك الآن", cta: "ناقش طريقة عملي" },
};

/** The second scene of /marketing: the light has set into ribbons, and these are the things every engine is made for. */
export const growthCopy: Record<Locale, { title: string; intro: string; points: { name: string; desc: string }[] }> = {
  en: {
    title: "THE NEXT ERA OF GROWTH ENGINES",
    intro: "People now find companies through search results, AI answers and agents that act for them. GAMEPLAN growth engines are optimised for all three by default, and for what happens after the click.",
    points: [
      { name: "SEO", desc: "Search engine optimised" },
      { name: "GEO", desc: "Generative engine optimised" },
      { name: "AEO", desc: "Answer engine optimised" },
      { name: "SEvO", desc: "Search everywhere optimised" },
      { name: "CRO", desc: "Conversion rate optimised" },
      { name: "POST-CLICK", desc: "Every landing page follows through on the click" },
      { name: "EXPERIENCE", desc: "Clear, fast and easy to use" },
      { name: "AGENT TO AGENT", desc: "Compatible with the AI agents your customers use" },
    ],
  },
  ar: {
    title: "الجيل القادم من محركات النمو",
    intro: "يصل الناس اليوم إلى الشركات عبر نتائج البحث وإجابات الذكاء الاصطناعي ووكلاء رقميين يعملون نيابةً عنهم. محركات النمو من جيم بلان مهيأة لذلك كله افتراضيًا، ولما يحدث بعد النقرة أيضًا.",
    points: [
      { name: "SEO", desc: "مهيأة لمحركات البحث" },
      { name: "GEO", desc: "مهيأة لمحركات الذكاء التوليدي" },
      { name: "AEO", desc: "مهيأة لمحركات الإجابة" },
      { name: "SEvO", desc: "مهيأة للبحث أينما كان" },
      { name: "CRO", desc: "مهيأة لرفع معدل التحويل" },
      { name: "ما بعد النقرة", desc: "كل صفحة هبوط تكمل ما وعدت به النقرة" },
      { name: "التجربة", desc: "واضحة وسريعة وسهلة الاستخدام" },
      { name: "من وكيل إلى وكيل", desc: "متوافقة مع وكلاء الذكاء الاصطناعي لدى عملائك" },
    ],
  },
};

/** The third scene of /marketing: branding and packaging, beside a landscape in four panels; one step to a panel. */
export const chosenCopy: Record<Locale, { title: string; intro: string; steps: [string, string, string, string] }> = {
  en: {
    title: "FROM BRANDING TO PACKAGING",
    intro: "A brand is chosen in the moment someone sees it. Our growth engine handles everything that shapes that moment, from the first concept to packaging designs and final renders, in minutes.",
    steps: ["Concept", "Brand identity", "Packaging design", "Final renders"],
  },
  ar: {
    title: "من الهوية إلى التغليف",
    intro: "تُختار العلامة في اللحظة التي تقع عليها العين. يتولى محرك النمو لدينا كل ما يصنع تلك اللحظة، من الفكرة الأولى إلى تصاميم التغليف والصور النهائية، خلال دقائق.",
    steps: ["الفكرة", "هوية العلامة", "تصميم التغليف", "الصور النهائية"],
  },
};

/** The fourth scene of /marketing: content, beside a boat on a river of cut paper. */
export const contentCopy: Record<Locale, { title: string; intro: string; points: [string, string][] }> = {
  en: {
    title: "CONTENT MARKETING",
    intro: "Our growth engine creates content with your brand image in mind. Everything is prepared ahead of time, so a full month is ready before the first post goes out.",
    points: [
      ["On brand", "Every piece keeps to your look and your voice."],
      ["A month ahead", "Thirty days of content, ready to be posted."],
      ["Reports done", "Engagement and metrics are read automatically and written up."],
      ["On trend", "The engine adapts to the latest trends."],
    ],
  },
  ar: {
    title: "التسويق بالمحتوى",
    intro: "يصنع محرك النمو لدينا محتوى ينطلق من صورة علامتك. كل شيء يُحضَّر مسبقًا، فيكون محتوى شهر كامل جاهزًا قبل نشر أول منشور.",
    points: [
      ["بهوية علامتك", "كل قطعة محتوى تلتزم بشكل علامتك وصوتها."],
      ["شهر إلى الأمام", "محتوى ثلاثين يومًا جاهز للنشر."],
      ["التقارير جاهزة", "تُقرأ أرقام التفاعل والأداء تلقائيًا وتُكتب تقاريرها."],
      ["مع كل جديد", "يتكيف المحرك مع أحدث الاتجاهات."],
    ],
  },
};

/** The fifth scene of /marketing: media buying, with the title behind a mountain; each part of it stays on one line. */
export const mediaCopy: Record<Locale, { title: [string, string]; what: [string, string]; how: [string, string] }> = {
  en: {
    title: ["AI MEDIA", "BUYING"],
    what: ["What it is", "The use of machine learning, predictive models, and AI agents to plan, purchase, optimise, and measure ad placements."],
    how: ["What it does for you", "GAMEPLAN growth engines put it to work on your campaigns. They plan and buy placements, move budget towards the ads that perform, and show you what your spend brings back. You set the goals and the limits."],
  },
  ar: {
    title: ["شراء الإعلانات", "بالذكاء الاصطناعي"],
    what: ["ما هو؟", "استخدام تعلّم الآلة والنماذج التنبؤية ووكلاء الذكاء الاصطناعي لتخطيط المساحات الإعلانية وشرائها وتحسينها وقياس نتائجها."],
    how: ["ماذا يقدّم لك؟", "تضع محركات النمو من جيم بلان هذه التقنية في خدمة حملاتك. تخطط للمساحات الإعلانية وتشتريها، وتوجّه الميزانية نحو الإعلانات الأفضل أداءً، وتُظهر لك عائد إنفاقك. أنت تحدد الأهداف والحدود."],
  },
};

/** The first and the last words of the scenes on /marketing: the name of the growth engine in the room, and the title at the glass prism. */
export const prismCopy: Record<Locale, { title: string; intro: string; end: string; cta: string }> = {
  en: { title: "Introducing Prism", intro: "GAMEPLAN’s marketing growth engine", end: "Your marketing engine is waiting", cta: "DISCUSS YOUR MARKETING ENGINE" },
  ar: { title: "نقدّم لكم بريزم", intro: "محرك النمو التسويقي من جيم بلان", end: "محرك تسويقك بانتظارك", cta: "ناقش نظام التسويق الخاص بك" },
};

/** The opening title of /operations, line by line (components/sections/operations-hero.tsx). */
export const operationsTitle: Record<Locale, string[]> = {
  en: ["A new beginning", "lies ahead"],
  ar: ["بداية جديدة", "تنتظرنا"],
};

/** Before the gates of light on /operations, where the flight over the desert ends. */
export const gatesCopy: Record<Locale, { title: string; points: string[] }> = {
  en: { title: "We carry out the work itself, from the first sample to the daily running of an organisation.", points: ["Manufacturing", "Development and formulation", "Packaging and suppliers", "Production and launch"] },
  ar: { title: "ننفّذ العمل بأنفسنا، من العيّنة الأولى إلى التشغيل اليومي للمؤسسة.", points: ["التصنيع", "التطوير وتركيب المنتجات", "التغليف والموردون", "الإنتاج والإطلاق"] },
};

/**
 * The constellation of departments on /operations: one star each, and the case for handing it over, shown when someone points at it.
 * It says what we set out to do; no figure or result belongs here unless it has been measured.
 */
export type Star = "marketing" | "sales" | "operations" | "technology" | "finance" | "success" | "product" | "people";
export const skyCopy: Record<Locale, { title: string; label: string; points: { title: string; text: string }[]; stars: Record<Star, { name: string; claim: string; text: string }> }> = {
  en: {
    title: "Just point, we'll take care of the rest.", label: "Operation",
    points: [
      { title: "Departments and projects", text: "Hand us one department or a whole project. We bring the people and the AI systems, and run the work every day." },
      { title: "Organisations we manage, such as ASL", text: "We run whole organisations too, so you can grow without building every team from scratch." },
    ],
    stars: {
      marketing: { name: "Marketing", claim: "More campaigns out the door, for less.", text: "We plan, make and publish with AI doing the heavy lifting. You launch sooner, spend less on production and put more behind what sells." },
      sales: { name: "Sales", claim: "Answer first. Close sooner.", text: "Every enquiry gets a quick reply, a clear proposal and a follow-up nobody forgets. Your team spends its hours with buyers, not spreadsheets." },
      operations: { name: "Operations", claim: "Do more with the team you have.", text: "We take out the repeated steps, the waiting and the double entry. Work moves faster, costs less to deliver and leaves you room to grow." },
      technology: { name: "Technology", claim: "One system, not ten that don't talk.", text: "We build the software your teams need, connect what works and retire what doesn't. You pay for less and wait for less." },
      finance: { name: "Finance", claim: "Know where your money is today.", text: "Invoices go out on time, costs are checked as they happen and reports are ready when you need them. You decide sooner and waste less." },
      success: { name: "Customer Success", claim: "Keep the customers you worked to win.", text: "Questions are answered faster and problems are caught early. You can serve more customers without adding a desk for each one." },
      product: { name: "Product", claim: "From idea to shelf, without the long wait.", text: "One team handles formulation, suppliers, packaging and production. Fewer handovers mean fewer delays and fewer surprise costs." },
      people: { name: "Human Resources", claim: "Hire well. Get them going sooner.", text: "We handle the search, the paperwork and the first weeks. Your managers get their time back to lead a growing team." },
    },
  },
  ar: {
    title: "أشِر فقط، ونحن نتولّى الباقي.", label: "التشغيل",
    points: [
      { title: "الأقسام والمشاريع", text: "سلّمنا قسماً واحداً أو مشروعاً كاملاً. نوفّر الفريق وأنظمة الذكاء الاصطناعي، وندير العمل كل يوم." },
      { title: "مؤسسات نديرها، مثل ASL", text: "ندير مؤسسات كاملة أيضاً، لتنمو شركتك من دون أن تبني كل فريق من الصفر." },
    ],
    stars: {
      marketing: { name: "التسويق", claim: "حملات أكثر، بتكلفة أقل.", text: "نخطّط وننتج وننشر، والذكاء الاصطناعي يحمل العبء الأكبر. تنطلق أسرع، وتنفق أقل على الإنتاج، وتستثمر أكثر فيما يبيع." },
      sales: { name: "المبيعات", claim: "كن أول من يردّ، وأسرع من يُتمّ الصفقة.", text: "كل استفسار يلقى رداً سريعاً وعرضاً واضحاً ومتابعة لا تُنسى. يقضي فريقك وقته مع العملاء، لا مع الجداول." },
      operations: { name: "العمليات", claim: "أنجز أكثر بفريقك الحالي.", text: "نزيل الخطوات المكررة والانتظار وإدخال البيانات مرتين. يتحرّك العمل أسرع، وتقلّ تكلفته، وتتّسع أمامك مساحة النمو." },
      technology: { name: "التقنية", claim: "نظام واحد، بدل عشرة لا تتواصل.", text: "نبني البرمجيات التي تحتاجها فرقك، ونربط ما ينفع، ونستغني عمّا لا ينفع. تدفع أقل وتنتظر أقل." },
      finance: { name: "المالية", claim: "اعرف أين أموالك اليوم.", text: "تصدر الفواتير في موعدها، وتُراجَع التكاليف أولاً بأول، وتجد التقارير جاهزة حين تحتاجها. تقرّر أسرع وتهدر أقل." },
      success: { name: "نجاح العملاء", claim: "حافظ على عملاء تعبت لتكسبهم.", text: "نجيب عن الأسئلة أسرع ونكتشف المشكلات مبكراً. تخدم عملاء أكثر من دون موظف إضافي لكل عميل جديد." },
      product: { name: "المنتج", claim: "من الفكرة إلى الرف، بلا انتظار طويل.", text: "فريق واحد يتولّى التركيبة والموردين والتغليف والإنتاج. كلما قلّ التسليم بين الفرق، قلّ التأخير وقلّت التكاليف المفاجئة." },
      people: { name: "الموارد البشرية", claim: "وظّف الأنسب، ليبدأ أسرع.", text: "نتولّى البحث والأوراق والأسابيع الأولى. يستعيد مديروك وقتهم لقيادة فريق ينمو." },
    },
  },
};

/** Sport on /operations: the positions on the pitch, from the back to the front; the last one is the handover. */
export const sportCopy: Record<Locale, { label: string; title: string; intro: string; us: string; them: string; pass: string; plays: { name: string; text: string }[] }> = {
  en: {
    label: "Sport", title: "Gameplan began in sport.", intro: "We manage federations, clubs and events in full, with our people beside the client’s own.",
    us: "Our people", them: "The client’s own", pass: "Pass the ball",
    plays: [
      { name: "Federations", text: "Strategy, governance, finance and high performance." },
      { name: "Leagues and events", text: "Format, venue, production, broadcast and event day." },
      { name: "Technology and AI", text: "Club portals, player data and routine administration." },
      { name: "Clubs", text: "Sporting, financial and commercial management." },
      { name: "Sponsorship", text: "Rights, prices, negotiation and reports." },
      { name: "Handover", text: "Each department returns to the client’s staff." },
    ],
  },
  ar: {
    label: "الرياضة", title: "بدأت جيم بلان من الرياضة.", intro: "ندير الاتحادات والأندية والفعاليات بالكامل، ويعمل فريقنا جنباً إلى جنب مع فريق العميل.",
    us: "فريقنا", them: "فريق العميل", pass: "مرّر الكرة",
    plays: [
      { name: "الاتحادات", text: "الاستراتيجية والحوكمة والمالية والأداء الرياضي العالي." },
      { name: "البطولات والفعاليات", text: "نظام المنافسة والموقع والإنتاج والبث ويوم الفعالية." },
      { name: "التقنية والذكاء الاصطناعي", text: "بوابات الأندية وبيانات اللاعبين والأعمال الإدارية المتكررة." },
      { name: "الأندية", text: "الإدارة الرياضية والمالية والتجارية." },
      { name: "الرعاية", text: "الحقوق والأسعار والتفاوض والتقارير." },
      { name: "التسليم", text: "يعود كل قسم إلى فريق العميل." },
    ],
  },
};

/** The end of /operations, by the palm. */
export const operationsEnd: Record<Locale, { title: string; cta: string }> = {
  en: { title: "Let’s start building together", cta: "Talk to us" },
  ar: { title: "لنبدأ البناء معاً", cta: "تواصل معنا" },
};

/** The opening title of /software, line by line; the two halves stand on either side of the computer. */
export const softwareTitle: Record<Locale, [string[], string[]]> = {
  en: [["WELCOME", "TO THE"], ["AGE", "OF AI"]],
  ar: [["مرحبًا بكم", "في عصر"], ["الذكاء", "الاصطناعي"]],
};
