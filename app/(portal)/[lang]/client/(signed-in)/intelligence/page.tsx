import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IntelligenceView, PortalLoading } from "@/components/client-portal/portal-views";
import { hasLocale } from "@/i18n/translations";

export const metadata: Metadata = { title: "Intelligence monitoring · Gameplan client portal", robots: { index: false, follow: false } };

export default async function Page({ params }: PageProps<"/[lang]/client/intelligence">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <Suspense fallback={<PortalLoading />}><IntelligenceView locale={lang} /></Suspense>;
}
