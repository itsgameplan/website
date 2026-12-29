import { useEffect, useRef, type CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import type { Locale } from "@/i18n/translations";
import { pagePath } from "@/lib/site-links";
import { useGlassStage } from "@/components/ui/glass-links";
import { glassStage } from "@/lib/glass-stage";
import { canDraw } from "@/lib/render-quality";

const sectors = [
  ["stethoscope", "Healthcare", "Patient records, clinics and hospital operations.", "الرعاية الصحية", "سجلات المرضى وإدارة العيادات والمستشفيات."],
  ["bell", "Hospitality & Travel", "Enquiries, quotations, rooms and guest service.", "الضيافة والسفر", "الاستفسارات وعروض الأسعار والغرف وخدمة الضيوف."],
  ["scales", "Legal", "Cases, hearings, documents and fees.", "الخدمات القانونية", "القضايا والجلسات والمستندات والأتعاب."],
  ["bag", "Fashion & Retail", "Market analysis, design, branding and online sales.", "الأزياء والتجزئة", "تحليل السوق والتصميم والهوية التجارية والبيع عبر الإنترنت."],
  ["robot", "Manufacturing", "Quotations, planning, technical questions and product development.", "التصنيع", "عروض الأسعار والتخطيط والاستفسارات الفنية وتطوير المنتجات."],
  ["goods", "Food, Drink & Consumer Goods", "Formulation, packaging, launch and marketing.", "الأغذية والمشروبات والسلع الاستهلاكية", "تطوير التركيبات والتغليف وإطلاق المنتجات وتسويقها."],
  ["excavator", "Heavy Industry", "Equipment records, maintenance and planning.", "الصناعات الثقيلة", "سجلات المعدات والصيانة والتخطيط."],
  ["arrow", "Other Sectors", "Tell us what makes your business difficult to run.", "قطاعات أخرى", "حدّثنا عن الصعوبات التي تواجهك في إدارة أعمالك."],
] as const;

/** In window heights: when the black hole has closed and the heading shows, where the first sector starts, and how long each one has. */
const HEADING = .32, FIRST = 1.3, EACH = .8, FADE = .24;
const LENGTH = FIRST + EACH * sectors.length;
const ramp = (v: number) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
/** How much of each part shows with the page `y` window heights into the section: the heading first, then the sectors. Never two at once. */
const partsAt = (y: number) => [
  ramp((y - HEADING) / FADE) * ramp((FIRST - y) / FADE),
  ...sectors.map((_, i) => {
    const start = FIRST + i * EACH;
    return ramp((y - start) / FADE) * ramp((start + EACH - y) / FADE);
  }),
];

/**
 * The light of the opening closes into a black hole (lib/black-hole.ts) around `data-hole`, the circle that stays in the middle of the window.
 * In it the sectors take turns as one scrolls. Without 3D, or for those who prefer less motion, they stand in a plain grid instead.
 */
export function SectorsSection({ locale }: { locale: Locale }) {
  const ar = locale === "ar";
  const grid = useGlassStage("sectors"), section = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = section.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!canDraw()) { el.toggleAttribute("data-flat", true); return; }
    const parts = [...el.querySelectorAll<HTMLElement>("[data-part]")], was = parts.map(() => -1);
    let raf = 0, last = 0, y = NaN;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const to = -el.getBoundingClientRect().top / (el.offsetHeight / (LENGTH + 1)), dt = Math.min(.05, (now - last) / 1000);
      last = now;
      y = Number.isNaN(y) || Math.abs(to - y) > 3 ? to : y + (to - y) * (1 - Math.exp(-dt * 7)); // jumps do not run through all of them
      partsAt(y).forEach((v, i) => {
        v = Math.round(v * 200) / 200;
        if (i && glassStage.sectors) glassStage.sectors.shown[i - 1] = v;
        if (v === was[i]) return;
        was[i] = v;
        parts[i].style.setProperty("--shown", String(v));
        parts[i].toggleAttribute("data-on", v > .5);
      });
    };
    const sight = new IntersectionObserver(([e]) => { cancelAnimationFrame(raf); if (e.isIntersecting) raf = requestAnimationFrame(frame); });
    sight.observe(el);
    return () => { sight.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  /** The link is reached with the keyboard before its sector is on screen. */
  const showLast = () => {
    const el = section.current;
    if (!el || el.querySelector("article:last-child")?.hasAttribute("data-on")) return;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY + (LENGTH - EACH / 2) * el.offsetHeight / (LENGTH + 1), behavior: "instant" });
  };

  return (
    <section ref={section} id="sectors" className="gp-sectors" style={{ "--way": LENGTH + 1 } as CSSProperties} aria-labelledby="sectors-title">
      <div className="gp-sectors-inner">
        <div className="gp-sector-head" data-part>
        <h2 className="gp-display" id="sectors-title">{ar ? "نعمل في قطاعات متنوعة." : "We work across sectors."}</h2>
        <p>{ar ? "ندرس طريقة عمل فريقك، ونحدّد ما يمكن للذكاء الاصطناعي إعداده، ونتولّى المهام التي تتطلّب تقديرًا بشريًا." : "We study how your team works, decide what AI can prepare and take on the tasks that need human judgement."}</p>
        </div>
        <div className="gp-sector-grid" data-hole ref={grid}>
          <canvas aria-hidden="true" />
          {sectors.map(([shape, title, description, arabicTitle, arabicDescription]) => (
            <article key={shape} data-shape={shape} data-part>
              <div className="gp-sector-art" data-glass-slot>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/services/sector-${shape}.webp`} loading="lazy" alt="" width={480} height={320} />
              </div>
              <h3 className="gp-display">{ar ? arabicTitle : title}</h3>
              <p>{ar ? arabicDescription : description}</p>
              {shape === "arrow" && <a href={pagePath(locale, "contact")} onFocus={showLast}>{ar ? "تواصل معنا" : "Talk to us"} <ArrowUpRight aria-hidden="true" /></a>}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
