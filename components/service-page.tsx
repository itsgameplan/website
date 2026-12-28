"use client";

import { OperationsHero } from "@/components/sections/operations-hero";
import { PageShell } from "@/components/page-shell";
import type { Dictionary, Locale } from "@/i18n/translations";
import type { ServicePage as Service } from "@/lib/site-links";

/** /operations is one flight through the desert, from the title to the way to the contact form; /software and /marketing are made of their own sections. */
export function ServicePage({ locale, t, page }: { locale: Locale; t: Dictionary; page: Exclude<Service, "software" | "marketing"> }) {
  return (
    <PageShell locale={locale} t={t} page={page}>
      <OperationsHero locale={locale} />
    </PageShell>
  );
}
