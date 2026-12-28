import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { MarketingHero } from "@/components/sections/marketing-hero";
import { siteNav } from "@/i18n/site-nav";
import { dictionaries, hasLocale } from "@/i18n/translations";
import { NOINDEX } from "@/lib/seo/metadata";

/** This route currently remains excluded from search results. */
export async function generateMetadata({ params }: PageProps<"/[lang]/marketing">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { name, pages } = siteNav[lang];
  return { title: { absolute: `${pages.marketing} | ${name}` }, robots: NOINDEX };
}

export default async function Page({ params }: PageProps<"/[lang]/marketing">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <PageShell locale={lang} t={dictionaries[lang]} page="marketing">
      <MarketingHero locale={lang} />
    </PageShell>
  );
}
