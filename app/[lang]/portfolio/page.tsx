import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GameplanPortfolio } from "@/components/gameplan-portfolio";
import { siteNav } from "@/i18n/site-nav";
import { dictionaries, hasLocale } from "@/i18n/translations";
import { NOINDEX } from "@/lib/seo/metadata";

/** This route currently remains excluded from search results. */
export async function generateMetadata({ params }: PageProps<"/[lang]/portfolio">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { name, pages } = siteNav[lang];
  return { title: { absolute: `${pages.portfolio} | ${name}` }, robots: NOINDEX };
}

export default async function Page({ params }: PageProps<"/[lang]/portfolio">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <GameplanPortfolio locale={lang} t={dictionaries[lang]} />;
}
