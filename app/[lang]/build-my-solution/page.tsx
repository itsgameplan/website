import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SolutionsPage } from "@/components/solutions-page";
import { dictionaries, hasLocale } from "@/i18n/translations";
import { PageJsonLd } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

export async function generateMetadata({ params }: PageProps<"/[lang]/build-my-solution">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return pageMetadata(lang, "solutions");
}

export default async function Page({ params }: PageProps<"/[lang]/build-my-solution">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <>
    <PageJsonLd locale={lang} page="solutions" />
    <SolutionsPage locale={lang} t={dictionaries[lang]} />
  </>;
}
