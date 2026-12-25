import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ServicePage } from "@/components/service-page";
import { siteNav } from "@/i18n/site-nav";
import { dictionaries, hasLocale } from "@/i18n/translations";
import { NOINDEX } from "@/lib/seo/metadata";

/** Kept out of search results while the text is a placeholder (see i18n/service-pages.ts). */
export async function generateMetadata({ params }: PageProps<"/[lang]/marketing">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { name, pages } = siteNav[lang];
  return { title: { absolute: `${pages.marketing} | ${name}` }, robots: NOINDEX };
}

export default async function Page({ params }: PageProps<"/[lang]/marketing">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <ServicePage locale={lang} t={dictionaries[lang]} page="marketing" />;
}
