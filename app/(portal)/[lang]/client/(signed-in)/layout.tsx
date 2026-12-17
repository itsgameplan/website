import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PortalSide } from "@/components/client-portal/portal-views";
import { SidePanelLoading } from "@/components/ui/side-panel";
import { hasLocale } from "@/i18n/translations";

/** The side bar stays while the pages next to it change. Every page checks for itself who is signed in. */
export default async function SignedInLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <div className="sp-shell">
      <Suspense fallback={<SidePanelLoading />}><PortalSide locale={lang} /></Suspense>
      <main className="cp-main">{children}</main>
    </div>
  );
}
