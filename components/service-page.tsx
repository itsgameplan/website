"use client";

import { ArrowUpRight } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { Reveal } from "@/components/ui/reveal";
import { servicePlaceholder } from "@/i18n/service-pages";
import { siteNav } from "@/i18n/site-nav";
import type { Dictionary, Locale } from "@/i18n/translations";
import { pagePath, type ServicePage as Service } from "@/lib/site-links";

/** /marketing, /software and /operations: one layout with placeholder text for now. */
export function ServicePage({ locale, t, page }: { locale: Locale; t: Dictionary; page: Service }) {
  const s = servicePlaceholder[locale];
  return (
    <PageShell locale={locale} t={t} page={page}>
      <section className="gp-page-hero">
        <div className="gp-page-inner">
          <Reveal><span className="gp-page-tag gp-mono">{s.tag}</span></Reveal>
          <Reveal delay={80}><h1 className="gp-display gp-page-title"><em>{siteNav[locale].pages[page]}</em></h1></Reveal>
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
          <Reveal><h2 className="gp-page-label gp-mono">{s.moreTitle}</h2></Reveal>
          <Reveal delay={80}><p className="gp-solutions-how">{s.more}</p></Reveal>
        </div>
      </section>
    </PageShell>
  );
}
