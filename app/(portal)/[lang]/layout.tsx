import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Geist, Geist_Mono, IBM_Plex_Sans_Arabic } from "next/font/google";
import "../../admin/themes.css";
import "../../admin/admin.css";
import "../../admin/glass.css";
import "../../admin/backgrounds.css";
import "../../admin/side-panel.css";
import "../../admin/quality.css";
import "../portal.css";
import { Ambient } from "@/components/admin/ambient";
import { QualityMonitor } from "@/components/admin/quality";
import { PortalMotion } from "@/components/client-portal/portal-motion";
import { clientPortal } from "@/i18n/client-portal";
import { hasLocale, locales } from "@/i18n/translations";
import { QUALITY_SCRIPT } from "@/lib/admin-quality";
import { THEME_SCRIPT } from "@/lib/admin-theme";
import { PORTAL_SCRIPT } from "@/lib/portal-look";
import { NAV_SCRIPT } from "@/lib/side-panel";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const arabic = IBM_Plex_Sans_Arabic({ variable: "--font-arabic", subsets: ["arabic"], weight: ["400", "500", "600", "700"], preload: false });

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

/**
 * The client portal has its own root layout, as the admin area does: it uses the admin's glass styles, themes and
 * backgrounds (the same saved choice on a device), and none of the public site's styles.
 */
export default async function PortalLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const c = clientPortal[lang];
  return (
    // the script sets the saved look on <html> before first paint, so the attributes differ from the server's
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} className={`${geistSans.variable} ${geistMono.variable} ${arabic.variable}`} suppressHydrationWarning>
      <body className="ga-body cp-body">
        <script dangerouslySetInnerHTML={{ __html: `${QUALITY_SCRIPT};${THEME_SCRIPT};${NAV_SCRIPT};${PORTAL_SCRIPT}` }} />
        <div className="gx-backdrop" aria-hidden="true" />
        <QualityMonitor />
        <Suspense fallback={null}><Ambient /></Suspense>
        {children}
        <PortalMotion welcomeTo={c.welcomeTo} portalName={c.portalName} skip={c.skip} />
      </body>
    </html>
  );
}
