import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortalLoading, SolutionsView } from "@/components/client-portal/portal-views";
import { hasLocale } from "@/i18n/translations";

export const metadata: Metadata = { title: "My solutions · Gameplan client portal", robots: { index: false, follow: false } };

export default async function Page({ params }: PageProps<"/[lang]/client/solutions">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <Suspense fallback={<PortalLoading />}><SolutionsView locale={lang} /></Suspense>;
}
