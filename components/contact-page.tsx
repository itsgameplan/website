"use client";

import { Mail } from "lucide-react";
import { Reveal } from "@/components/ui/reveal";
import { PageShell } from "@/components/page-shell";
import { BriefForm } from "@/components/brief-form";
import { contactCopy } from "@/i18n/contact";
import { briefForms } from "@/i18n/brief-forms";
import type { Dictionary, Locale } from "@/i18n/translations";
import { CONTACT_EMAIL } from "@/lib/site-links";

/** Contact page: a short intro, the click-to-compose form, then direct email. */
export function ContactPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const c = contactCopy[locale];
  const brief = briefForms[locale].contact;
  return (
    <PageShell locale={locale} t={t} page="contact">
      <section className="gp-page-hero gp-contact-hero">
        <div className="gp-page-inner">
          <Reveal><span className="gp-page-tag gp-mono">{c.tag}</span></Reveal>
          <Reveal delay={80}><h1 className="gp-display gp-page-title">{brief.title} <em>{brief.accent}</em></h1></Reveal>
          <Reveal delay={140}><p className="gp-page-intro">{brief.intro}</p></Reveal>
          <Reveal delay={200}><BriefForm locale={locale} kind="contact" /></Reveal>
        </div>
      </section>

      <section className="gp-page-block">
        <div className="gp-page-inner">
          <Reveal>
            <div>
              <h2 className="gp-page-label gp-mono">{c.directTitle}</h2>
              <p className="gp-contact-direct">{c.directDesc}{" "}
                <a href={`mailto:${CONTACT_EMAIL}`} dir="ltr"><Mail size={18} />{CONTACT_EMAIL}</a>
              </p>
            </div>
          </Reveal>
        </div>
      </section>
    </PageShell>
  );
}
