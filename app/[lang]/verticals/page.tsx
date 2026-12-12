import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VerticalsPage } from "@/components/verticals-page";
import { dictionaries, hasLocale } from "@/i18n/translations";
import { PageJsonLd } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

export async function generateMetadata({ params }: PageProps<"/[lang]/verticals">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return pageMetadata(lang, "verticals");
}

export default async function Page({ params }: PageProps<"/[lang]/verticals">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <>
    <PageJsonLd locale={lang} page="verticals" />
    <VerticalsPage locale={lang} t={dictionaries[lang]} />
  </>;
}
