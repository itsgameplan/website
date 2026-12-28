import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SoftwarePage } from "@/components/software-page";
import { siteNav } from "@/i18n/site-nav";
import { dictionaries, hasLocale } from "@/i18n/translations";
import { NOINDEX } from "@/lib/seo/metadata";

/** This route currently remains excluded from search results. */
export async function generateMetadata({ params }: PageProps<"/[lang]/software">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { name, pages } = siteNav[lang];
  return { title: { absolute: `${pages.software} | ${name}` }, robots: NOINDEX };
}

export default async function Page({ params }: PageProps<"/[lang]/software">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <SoftwarePage locale={lang} t={dictionaries[lang]} />;
}
