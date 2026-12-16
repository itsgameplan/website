import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortalLoading, WelcomeView } from "@/components/client-portal/portal-views";
import { hasLocale } from "@/i18n/translations";

export const metadata: Metadata = { title: "Welcome · Gameplan client portal", robots: { index: false, follow: false } };

export default async function Page({ params }: PageProps<"/[lang]/client/dashboard">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <Suspense fallback={<PortalLoading />}><WelcomeView locale={lang} /></Suspense>;
}
