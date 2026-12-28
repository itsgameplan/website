import { ArrowUpRight } from "lucide-react";
import type { Locale } from "@/i18n/translations";
import { pagePath } from "@/lib/site-links";
import { useGlassStage } from "@/components/ui/glass-links";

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

export function SectorsSection({ locale }: { locale: Locale }) {
  const ar = locale === "ar";
  const grid = useGlassStage("sectors");
  return (
    <section id="sectors" className="gp-sectors" aria-labelledby="sectors-title">
      <div className="gp-sectors-inner">
        <h2 className="gp-display" id="sectors-title">{ar ? "نعمل في قطاعات متنوعة." : "We work across sectors."}</h2>
        <p>{ar ? "ندرس طريقة عمل فريقك، ونحدّد ما يمكن للذكاء الاصطناعي إعداده، ونتولّى المهام التي تتطلّب تقديرًا بشريًا." : "We study how your team works, decide what AI can prepare and take on the tasks that need human judgement."}</p>
        <div className="gp-sector-grid" ref={grid}>
          <canvas aria-hidden="true" />
          {sectors.map(([shape, title, description, arabicTitle, arabicDescription]) => (
            <article key={shape} data-shape={shape}>
              <div className="gp-sector-art" data-glass-slot>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/services/glass-${shape}.webp`} loading="lazy" alt="" width={480} height={320} />
              </div>
              <h3 className="gp-display">{ar ? arabicTitle : title}</h3>
              <p>{ar ? arabicDescription : description}</p>
              {shape === "arrow" && <a href={pagePath(locale, "contact")}>{ar ? "تواصل معنا" : "Talk to us"} <ArrowUpRight aria-hidden="true" /></a>}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
