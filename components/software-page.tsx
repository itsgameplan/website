"use client";

import { PageShell } from "@/components/page-shell";
import { EqualizerSection } from "@/components/sections/equalizer-section";
import { FinaleSection } from "@/components/sections/finale-section";
import { SoftwareHero } from "@/components/sections/software-hero";
import type { Dictionary, Locale } from "@/i18n/translations";

/** /software: into an old computer, through what AI can take on, and out of a modern one. Inside the tube until FinaleSection. */
export function SoftwarePage({ locale, t }: { locale: Locale; t: Dictionary }) {
  return (
    <PageShell locale={locale} t={t} page="software">
      <SoftwareHero locale={locale} />
      <EqualizerSection locale={locale} />
      <FinaleSection locale={locale} />
    </PageShell>
  );
}
