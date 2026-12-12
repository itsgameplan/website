import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VenturePage } from "@/components/venture-page";
import { dictionaries, hasLocale } from "@/i18n/translations";
import { PageJsonLd } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

export async function generateMetadata({ params }: PageProps<"/[lang]/venture-program">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return pageMetadata(lang, "venture");
}

export default async function Page({ params }: PageProps<"/[lang]/venture-program">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <>
    <PageJsonLd locale={lang} page="venture" />
    <VenturePage locale={lang} t={dictionaries[lang]} />
  </>;
}
