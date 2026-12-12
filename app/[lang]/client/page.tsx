import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ClientLoginPage } from "@/components/client-login-page";
import { clientPortal } from "@/i18n/client-portal";
import { dictionaries, hasLocale, type Locale } from "@/i18n/translations";
import { currentClient } from "@/lib/client-session";

export async function generateMetadata({ params }: PageProps<"/[lang]/client">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return { title: `${lang === "ar" ? "بوابة العملاء" : "Client portal"} · Gameplan`, description: clientPortal[lang].intro, robots: { index: false, follow: true } };
}

/** Someone already signed in goes straight to their dashboard. */
async function SignedInRedirect({ locale }: { locale: Locale }) {
  if (await currentClient()) redirect(`/${locale}/client/dashboard`);
  return null;
}

export default async function Page({ params }: PageProps<"/[lang]/client">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <>
    <Suspense fallback={null}><SignedInRedirect locale={lang} /></Suspense>
    <ClientLoginPage locale={lang} t={dictionaries[lang]} />
  </>;
}
