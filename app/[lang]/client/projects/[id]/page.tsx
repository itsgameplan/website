import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortalFrame, PortalLoading } from "@/components/client-portal/portal-frame";
import { ClientProjectView } from "@/components/client-portal/portal-views";
import { hasLocale } from "@/i18n/translations";

export const metadata: Metadata = { title: "Client portal · Gameplan", robots: { index: false, follow: false } };

type Props = PageProps<"/[lang]/client/projects/[id]">;

/** The project id is only known per request, so the whole page streams in behind one boundary. */
async function ProjectPage({ params, searchParams }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <PortalFrame locale={lang}><ClientProjectView locale={lang} params={params} searchParams={searchParams} /></PortalFrame>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<PortalLoading />}><ProjectPage {...props} /></Suspense>;
}
