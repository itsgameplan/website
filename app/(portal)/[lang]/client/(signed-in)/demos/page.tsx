import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DemosView, PortalLoading } from "@/components/client-portal/portal-views";
import { hasLocale } from "@/i18n/translations";

export const metadata: Metadata = { title: "Demos · Gameplan client portal", robots: { index: false, follow: false } };

export default async function Page({ params, searchParams }: PageProps<"/[lang]/client/demos">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <Suspense fallback={<PortalLoading />}><DemosView locale={lang} searchParams={searchParams} /></Suspense>;
}
