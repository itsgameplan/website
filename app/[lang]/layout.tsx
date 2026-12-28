import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Geist, Geist_Mono } from "next/font/google";
import { dictionaries, hasLocale, locales } from "@/i18n/translations";
import { COMPANY, SITE_URL } from "@/lib/seo/site";
import "../globals.css";
import "../gameplan.css";
import "../pages.css";
import "../nav.css";
import "../wall.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const FONTS_URL = "https://fonts.googleapis.com/css2?family=Alexandria:wght@200;400;600;800;900&family=Anton&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans+Arabic:wght@400;500;700&family=Inter:wght@200;400;500;600;700;800&display=swap";
const NO_JS_CSS = ".gp-home{--open-at:.85s!important}.gp-reveal{opacity:1!important;transform:none!important;filter:none!important}.gp-pin-layer{position:static!important;--in:1}.gp-pin-item{opacity:1!important;transform:none!important;filter:none!important}.gp-momentum-words li{opacity:1!important;transform:none!important;filter:none!important}.gp-swap[hidden]{display:block!important}";

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  // defaults for anything below /[lang] that does not set its own (public pages do: lib/seo/metadata.ts)
  return { metadataBase: new URL(SITE_URL), title: COMPANY.name, description: dictionaries[lang].heroDesc, applicationName: COMPANY.name };
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();

  return (
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        {/* the display fonts, loaded in parallel with the page's own CSS instead of from inside it */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href={FONTS_URL} />
        {/* without JavaScript nothing is waiting to be revealed: show every section as it is */}
        <noscript><style>{NO_JS_CSS}</style></noscript>
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
