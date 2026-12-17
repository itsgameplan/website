import { Suspense } from "react";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./themes.css";
import "./admin.css";
import "./admin-panels.css";
import "./workspace.css";
import "./glass.css";
import "./intelligence.css";
import "./production.css";
import "./backgrounds.css";
import "./plans.css";
import "./side-panel.css";
import "./quality.css";
import { Ambient } from "@/components/admin/ambient";
import { QualityMonitor } from "@/components/admin/quality";
import { QUALITY_SCRIPT } from "@/lib/admin-quality";
import { THEME_SCRIPT } from "@/lib/admin-theme";
import { NAV_SCRIPT } from "@/lib/side-panel";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Admin · Gameplan", template: "%s · Gameplan Admin" },
  robots: { index: false, follow: false },
};

/** The admin area has its own root layout (English, no site chrome). */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    // this script sets data-gx-quality, data-gx-theme, data-gx-bg and data-gx-nav on <html> before first paint, so the attributes differ from the server's
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <body className="ga-body">
        <script dangerouslySetInnerHTML={{ __html: `${QUALITY_SCRIPT};${THEME_SCRIPT};${NAV_SCRIPT}` }} />
        <div className="gx-backdrop" aria-hidden="true" />
        <QualityMonitor />
        <Suspense fallback={null}>
          <Ambient />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
