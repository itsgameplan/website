export const locales = ["en", "ar"] as const;
export type Locale = (typeof locales)[number];
export const chapters = ["home", "process", "ventures", "advisory", "momentum", "about", "apply"] as const;
export type Chapter = (typeof chapters)[number];
export const dictionaries = {
  en: {
    formOrigin: "AN IDEA TAKES SHAPE", formSports: "THE WORLD OF SPORT", formLoader: "BUILT IN THE REAL WORLD", formVault: "VALUE THAT LASTS", formHint: "MOVE YOUR CURSOR TO DISTURB THE PARTICLES",
    menu: "CHAPTERS", skip: "SKIP TO CONTACT", explore: "SEE OUR WORK", sound: "SOUND",
    backToTop: "Gameplan, back to top", primaryNavigation: "Primary navigation", muteSounds: "Mute sounds", enableSounds: "Enable sounds", switchLanguage: "Switch to Arabic", blueprintCaption: "FIG. 01 / IDEA → IMPACT", mindset: "WHERE IT ALL STARTED", view: "VIEW", top: "TOP", tap: "TAP", emailSubject: "Let's build something",
    heroA: "BESPOKE AI SYSTEMS", heroB: "THAT OPERATE YOUR BUSINESS", heroDesc: "We build custom AI software for companies across industries. Our marketing engines and advisory work help teams modernise marketing, operations and technology.",
    aboutTag: "04 / OUR HERITAGE", aboutTitle: "WE STARTED", aboutAccent: "IN SPORT.", aboutDesc: "Our work in sport brought together strategy, technology and delivery. Today we apply that experience to companies across industries.",
    venturesTag: "01 / EARTH MOVING & MINING", venturesTitle: "EARTH MOVING", venturesAccent: "AND MINING.", venturesDesc: "Cairo Tech is an earth moving and equipment management company. It puts the right heavy machinery on site, keeps every machine working and tracks the whole fleet, from the first dig to the final grade.", venturesCoords: "N 30°02′48″ · E 31°14′09″ · ELEV 23 M", cairoName: "CAIRO TECH", diagramCourse: "COURSE 4/4", diagramTol: "TOL ±0.5 MM", diagramBase: "BASE 230.4 M", diagramHeight: "H 146.6 M", diagramTitle: "CAIRO TECH · DWG CT-04 · SCALE 1:500",
    ventureOne: "EXAMPLE PROJECTS", ventureOneDesc: "Work across companies and industries.",
    ventureTwo: "AI SOFTWARE", ventureTwoDesc: "Tools built around the work a team needs to do.",
    ventureThree: "MARKETING ENGINES", ventureThreeDesc: "Custom software for planning, producing and measuring marketing.",
    advisoryTag: "02 / ASL · DIGITAL GOLD", advisoryTitle: "BUY GOLD", advisoryAccent: "FROM YOUR PHONE.", advisoryDesc: "ASL lets you choose how much gold to buy and follow the value of your holdings in the app.",
    advisoryOne: "CHOOSE AN AMOUNT", advisoryTwo: "BUY IN THE APP", advisoryThree: "TRACK YOUR HOLDINGS",
    momentumTag: "03 / CASE STUDY", momentumTitle: "MOMENTUM:", momentumAccent: "FROM FORMULA TO SHELF.", momentumDesc: "We developed the drink, designed its packaging and worked on manufacturing and online sales.", momentumServices: "PRODUCT DEVELOPMENT · PACKAGING · MANUFACTURING · BRAND · E-COMMERCE", momentumFlavour: "PINK LEMONADE", momentumCta: "VISIT MOMENTUM",
    processTag: "05 / YOUR TURN", processTitle: "WHAT DOES YOUR TEAM NEED?", processAccent: "TO WHAT'S NEXT.", processDesc: "Explore custom AI software, marketing engines and operations advisory.",
    stepOne: "DISCOVER", stepOneDesc: "Find the opportunity worth pursuing.", stepTwo: "DESIGN", stepTwoDesc: "Shape a clear, compelling direction.", stepThree: "BUILD", stepThreeDesc: "Make it real, test it, refine it.", stepFour: "LAUNCH", stepFourDesc: "Put it in the world and keep moving.",
    applyTag: "06 / CONTACT", applyTitle: "WHAT ARE YOU", applyAccent: "WORKING ON?", applyDesc: "Tell us where your software, marketing or operations need to work better.", applyCta: "SEND YOUR BRIEF", footer: "CUSTOM AI SOFTWARE FOR THE WORK YOU DO.",
    home: "HOME", about: "HERITAGE", ventures: "CAIRO TECH", advisory: "ASL", momentum: "MOMENTUM", process: "YOUR TURN", apply: "CONTACT", replay: "REPLAY INTRO",
    aslAppStoreSmall: "Download on the", aslAppStore: "App Store", aslPlaySmall: "Get it on", aslPlay: "Google Play", aslWebsite: "VISIT ASL", momentumBuilt: "OUR WORK ON MOMENTUM", mProduct: "Product development", mPackaging: "Packaging", mTech: "Tech", mManufacturing: "Manufacturing", mBrand: "Brand", aiTitle: "AI",
    heritageCta: "EXPLORE OUR WORK IN SPORT", verticalsMeta: "Federations and institutions, sports campaigns, specialist projects and athlete sponsorship.", footerLogin: "LOGIN",
    verticalsLabel: "OUR WORK IN SPORT", verticalsTitle: "SPORT NEEDS", verticalsAccent: "PEOPLE TO RUN IT.", verticalsIntro: "We work with federations and institutions on their programmes, campaigns and specialist projects.", verticalsPhotoAlt: "The Gameplan team with medal-winning athletes and trophies at a West Asia table tennis championship",
    pillars: [
      { title: "FEDERATIONS & INSTITUTIONS", desc: "We help federations and sports institutions plan their work and manage delivery across the MENA region." },
      { title: "SPORTS CAMPAIGNS", desc: "We have managed and supported election campaigns for international federation candidates from Saudi Arabia, Jordan, Egypt and Turkey." },
      { title: "SPECIALIST PROJECTS", desc: "We take on defined projects in high performance, marketing and events, with a clear task and team for each one." },
    ],
    sponsorLabel: "ATHLETE SPONSORSHIP", sponsorTitle: "BACKING", sponsorAccent: "ATHLETES.", sponsorDesc: "We support high-performance athletes with funding and services that help them prepare and compete.", sponsorCaption: "OMAR ASSAR · TABLE TENNIS", sponsorPhotoAlt: "Omar Assar waving to the crowd at a WTT Champions event in Frankfurt",
    builtLabel: "EXAMPLES OF OUR WORK",
    buildItems: ["Consumer Goods", "Beauty & Cosmetics", "Wellness", "F&B", "Earth Moving & Construction", "Precious Metals"],
    footerTitle: "TELL US WHAT YOU'RE BUILDING.", footerExplore: "EXPLORE", footerWork: "WORK WITH US", footerFollow: "FOLLOW", footerRights: "ALL RIGHTS RESERVED.", footerTop: "BACK TO TOP",
  },
  ar: {
    formOrigin: "الفكرة تتشكل", formSports: "عالم الرياضة", formLoader: "نبني على أرض الواقع", formVault: "قيمة تدوم", formHint: "حرّك المؤشر لتتفاعل الجزيئات",
    menu: "الفصول", skip: "انتقل للتواصل", explore: "شاهد أعمالنا", sound: "الصوت",
    backToTop: "جيم بلان، العودة إلى الأعلى", primaryNavigation: "التنقل الرئيسي", muteSounds: "كتم الصوت", enableSounds: "تشغيل الصوت", switchLanguage: "التبديل إلى الإنجليزية", blueprintCaption: "رسم ٠١ / من الفكرة إلى الأثر", mindset: "حيث بدأ كل شيء", view: "عرض", top: "الأعلى", tap: "اضغط", emailSubject: "لنصنع شيئاً معاً",
    heroA: "أنظمة ذكاء اصطناعي مصمّمة خصيصًا", heroB: "لتشغيل أعمالكم", heroDesc: "نطوّر برمجيات مخصصة مدعومة بالذكاء الاصطناعي لشركات في قطاعات مختلفة. ونبني أنظمة تسويق ونقدّم استشارات لتحديث التسويق والعمليات والتقنية.",
    aboutTag: "٠٤ / إرثنا", aboutTitle: "بدأنا", aboutAccent: "في الرياضة.", aboutDesc: "جمع عملنا في الرياضة بين الاستراتيجية والتقنية والتنفيذ. واليوم نوظّف هذه الخبرة مع شركات في قطاعات مختلفة.",
    venturesTag: "٠١ / تحريك التربة والتعدين", venturesTitle: "تحريك التربة", venturesAccent: "والتعدين.", venturesDesc: "كايرو تك شركة متخصصة في أعمال تحريك التربة وإدارة المعدات. توفّر الآلات الثقيلة المناسبة في الموقع، وتحافظ على جاهزية كل آلة، وتتابع الأسطول بالكامل من أول حفر حتى التسوية النهائية.", venturesCoords: "N 30°02′48″ · E 31°14′09″ · ELEV 23 M", cairoName: "كايرو تك", diagramCourse: "المدماك ٤/٤", diagramTol: "تفاوت ±٠٫٥ مم", diagramBase: "القاعدة ٢٣٠٫٤ م", diagramHeight: "الارتفاع ١٤٦٫٦ م", diagramTitle: "كايرو تك · لوحة CT-04 · مقياس ١:٥٠٠",
    ventureOne: "نماذج من أعمالنا", ventureOneDesc: "أعمال نفّذناها لشركات في قطاعات مختلفة.",
    ventureTwo: "برمجيات ذكاء اصطناعي", ventureTwoDesc: "أدوات صُمّمت حول مهام الفريق اليومية.",
    ventureThree: "أنظمة تسويق", ventureThreeDesc: "برمجيات مخصصة لتخطيط التسويق وإنتاجه وقياس نتائجه.",
    advisoryTag: "٠٢ / أصل · الذهب الرقمي", advisoryTitle: "اشترِ الذهب", advisoryAccent: "من هاتفك.", advisoryDesc: "يتيح لك تطبيق أصل اختيار قيمة مشترياتك من الذهب ومتابعة قيمة ما تملكه عبر التطبيق.",
    advisoryOne: "حدّد المبلغ", advisoryTwo: "اشترِ عبر التطبيق", advisoryThree: "تابع ما تملكه",
    momentumTag: "٠٣ / دراسة حالة", momentumTitle: "مومنتم:", momentumAccent: "من التركيبة إلى الرف.", momentumDesc: "طوّرنا المشروب وصمّمنا تغليفه وعملنا على التصنيع والبيع عبر الإنترنت.", momentumServices: "تطوير المنتج · التغليف · التصنيع · العلامة التجارية · التجارة الإلكترونية", momentumFlavour: "ليموناضة وردية", momentumCta: "زيارة موقع مومنتم",
    processTag: "٠٥ / دورك", processTitle: "ما الذي يحتاجه فريقك؟", processAccent: "إلى الخطوة التالية.", processDesc: "تعرّف على البرمجيات المخصصة وأنظمة التسويق واستشارات العمليات.",
    stepOne: "نكتشف", stepOneDesc: "نحدد الفرصة التي تستحق السعي.", stepTwo: "نصمم", stepTwoDesc: "نرسم اتجاهاً واضحاً ومقنعاً.", stepThree: "نبني", stepThreeDesc: "ننفذ ونختبر ونحسن.", stepFour: "نطلق", stepFourDesc: "ننطلق إلى العالم ونواصل التقدم.",
    applyTag: "٠٦ / تواصل", applyTitle: "على ماذا", applyAccent: "تعمل؟", applyDesc: "أخبرنا أين تحتاج برمجياتك أو تسويقك أو عملياتك إلى تطوير.", applyCta: "أرسل موجز مشروعك", footer: "برمجيات ذكاء اصطناعي مخصصة لعملك.",
    home: "الرئيسية", about: "الإرث", ventures: "كايرو تك", advisory: "أصل", momentum: "مومنتم", process: "دورك", apply: "تواصل", replay: "إعادة المقدمة",
    aslAppStoreSmall: "حمّله من", aslAppStore: "App Store", aslPlaySmall: "احصل عليه من", aslPlay: "Google Play", aslWebsite: "زيارة موقع أصل", momentumBuilt: "عملنا في مومنتم", mProduct: "تطوير المنتج", mPackaging: "التغليف", mTech: "التقنية", mManufacturing: "التصنيع", mBrand: "العلامة التجارية", aiTitle: "الذكاء الاصطناعي",
    heritageCta: "استكشف عملنا في الرياضة", verticalsMeta: "الاتحادات والمؤسسات، والحملات الرياضية، والمشاريع المتخصصة، ورعاية الرياضيين.", footerLogin: "دخول",
    verticalsLabel: "عملنا في الرياضة", verticalsTitle: "الرياضة تحتاج", verticalsAccent: "إلى من يديرها.", verticalsIntro: "نعمل مع الاتحادات والمؤسسات في برامجها وحملاتها ومشاريعها المتخصصة.", verticalsPhotoAlt: "فريق جيم بلان مع رياضيين فائزين بالميداليات والكؤوس في بطولة غرب آسيا لكرة الطاولة",
    pillars: [
      { title: "الاتحادات والمؤسسات", desc: "نساعد الاتحادات والمؤسسات الرياضية على التخطيط لعملها وإدارة تنفيذه في أنحاء الشرق الأوسط وشمال أفريقيا." },
      { title: "الحملات الرياضية", desc: "أدرنا ودعمنا حملات انتخابية لمرشحين من السعودية والأردن ومصر وتركيا في اتحادات دولية." },
      { title: "مشاريع متخصصة", desc: "نتولّى مشاريع محددة في الأداء الرياضي والتسويق والفعاليات، بمهمة وفريق واضحين لكل مشروع." },
    ],
    sponsorLabel: "رعاية الرياضيين", sponsorTitle: "ندعم", sponsorAccent: "الرياضيين.", sponsorDesc: "ندعم رياضيي المستوى العالي بالتمويل والخدمات التي تساعدهم على الاستعداد والمنافسة.", sponsorCaption: "عمر عسر · كرة الطاولة", sponsorPhotoAlt: "عمر عسر يحيّي الجمهور في بطولة WTT للأبطال في فرانكفورت",
    builtLabel: "نماذج من أعمالنا",
    buildItems: ["السلع الاستهلاكية", "الجمال ومستحضرات التجميل", "العافية", "الأغذية والمشروبات", "تحريك التربة والإنشاءات", "المعادن الثمينة"],
    footerTitle: "أخبرنا بما تبنيه.", footerExplore: "استكشف", footerWork: "اعمل معنا", footerFollow: "تابعنا", footerRights: "جميع الحقوق محفوظة.", footerTop: "العودة للأعلى",
  },
};

export type Dictionary = (typeof dictionaries)[Locale];
export const hasLocale = (value: string): value is Locale => locales.some((locale) => locale === value);
