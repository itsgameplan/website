import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DemoAccessPage } from "@/components/demo-access-page";
import { demoAccess } from "@/i18n/demo-access";
import { dictionaries, hasLocale } from "@/i18n/translations";

export async function generateMetadata({ params }: PageProps<"/[lang]/demo">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return { title: `${demoAccess[lang].submit} · Gameplan`, description: demoAccess[lang].intro, robots: { index: false, follow: true } };
}

export default async function Page({ params }: PageProps<"/[lang]/demo">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <DemoAccessPage locale={lang} t={dictionaries[lang]} />;
}
