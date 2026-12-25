"use client";

import { ArrowUpRight } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { Reveal } from "@/components/ui/reveal";
import { solutions } from "@/i18n/solutions";
import type { Dictionary, Locale } from "@/i18n/translations";
import { pagePath } from "@/lib/site-links";

/** /build-my-solution: the custom solutions we build. Text only for now. */
export function SolutionsPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const s = solutions[locale];
  return (
    <PageShell locale={locale} t={t} page="solutions">
      <section className="gp-page-hero">
        <div className="gp-page-inner">
          <Reveal><span className="gp-page-tag gp-mono">{s.tag}</span></Reveal>
          <Reveal delay={80}><h1 className="gp-display gp-page-title">{s.title} {locale === "en" && <br />}<em>{s.accent}</em></h1></Reveal>
          <Reveal delay={160}><p className="gp-page-intro">{s.intro}</p></Reveal>
          <Reveal delay={220}>
            <div className="gp-page-actions"><a className="gp-primary" href={pagePath(locale, "contact")}>{s.cta}<ArrowUpRight size={19} /></a></div>
          </Reveal>
        </div>
      </section>

      <section className="gp-page-block">
        <div className="gp-page-inner">
          <Reveal><h2 className="gp-page-label gp-mono">{s.listTitle}</h2></Reveal>
          <ul className="gp-solutions">
            {s.list.map((item, i) => (
              <li key={item.title}><Reveal delay={i * 70}><h3>{item.title}</h3><p>{item.desc}</p></Reveal></li>
            ))}
          </ul>
        </div>
      </section>

      <section className="gp-page-block">
        <div className="gp-page-inner">
          <Reveal><h2 className="gp-page-label gp-mono">{s.howTitle}</h2></Reveal>
          <Reveal delay={80}><p className="gp-solutions-how">{s.how}</p></Reveal>
        </div>
      </section>
    </PageShell>
  );
}
