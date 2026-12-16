import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortalLoading, ProgressView } from "@/components/client-portal/portal-views";
import { hasLocale } from "@/i18n/translations";

export const metadata: Metadata = { title: "Development progress · Gameplan client portal", robots: { index: false, follow: false } };

export default async function Page({ params }: PageProps<"/[lang]/client/progress">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <Suspense fallback={<PortalLoading />}><ProgressView locale={lang} /></Suspense>;
}
