import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClientProjectView, PortalLoading } from "@/components/client-portal/portal-views";
import { hasLocale } from "@/i18n/translations";

export const metadata: Metadata = { title: "Project · Gameplan client portal", robots: { index: false, follow: false } };

type Props = PageProps<"/[lang]/client/projects/[id]">;

/** The project id is only known per request, so the whole page streams in behind one boundary. */
async function ProjectPage({ params, searchParams }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <ClientProjectView locale={lang} params={params} searchParams={searchParams} />;
}

export default function Page(props: Props) {
  return <Suspense fallback={<PortalLoading />}><ProjectPage {...props} /></Suspense>;
}
