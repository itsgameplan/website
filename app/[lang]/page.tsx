import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GameplanHome } from "@/components/gameplan-home";
import { dictionaries, hasLocale } from "@/i18n/translations";
import { PageJsonLd } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return pageMetadata(lang, "home");
}

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <>
    <PageJsonLd locale={lang} page="home" />
    <GameplanHome locale={lang} t={dictionaries[lang]} />
  </>;
}
