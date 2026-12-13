import { Suspense } from "react";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./admin.css";
import "./admin-panels.css";
import "./workspace.css";
import "./glass.css";
import "./intelligence.css";
import "./quality.css";
import { AmbientLine } from "@/components/admin/ambient-line";
import { QualityMonitor } from "@/components/admin/quality";
import { QUALITY_SCRIPT } from "@/lib/admin-quality";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Admin · Gameplan", template: "%s · Gameplan Admin" },
  robots: { index: false, follow: false },
};

/** The admin area has its own root layout (English, no site chrome). */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    // the quality script sets data-gx-quality on <html> before first paint, so the attribute differs from the server's
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <body className="ga-body">
        <script dangerouslySetInnerHTML={{ __html: QUALITY_SCRIPT }} />
        <div className="gx-backdrop" aria-hidden="true" />
        <QualityMonitor />
        <Suspense fallback={null}>
          <AmbientLine />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
