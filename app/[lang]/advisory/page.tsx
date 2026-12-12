import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdvisoryPage } from "@/components/advisory-page";
import { dictionaries, hasLocale } from "@/i18n/translations";
import { PageJsonLd } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

export async function generateMetadata({ params }: PageProps<"/[lang]/advisory">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return pageMetadata(lang, "advisory");
}

export default async function Page({ params }: PageProps<"/[lang]/advisory">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <>
    <PageJsonLd locale={lang} page="advisory" />
    <AdvisoryPage locale={lang} t={dictionaries[lang]} />
  </>;
}
