import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PortalSide } from "@/components/client-portal/portal-views";
import { hasLocale } from "@/i18n/translations";

/** The side bar stays while the pages next to it change. Every page checks for itself who is signed in. */
export default async function SignedInLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <div className="cp-shell">
      <Suspense fallback={<aside className="cp-side" aria-hidden="true"><div className="cp-rail" /></aside>}><PortalSide locale={lang} /></Suspense>
      <main className="cp-main">{children}</main>
    </div>
  );
}
