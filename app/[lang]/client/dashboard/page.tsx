import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortalFrame, PortalLoading } from "@/components/client-portal/portal-frame";
import { ClientDashboard } from "@/components/client-portal/portal-views";
import { hasLocale } from "@/i18n/translations";

export const metadata: Metadata = { title: "Client portal · Gameplan", robots: { index: false, follow: false } };

export default async function Page({ params }: PageProps<"/[lang]/client/dashboard">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <PortalFrame locale={lang}><Suspense fallback={<PortalLoading />}><ClientDashboard locale={lang} /></Suspense></PortalFrame>;
}
