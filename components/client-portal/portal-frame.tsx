import type { ReactNode } from "react";
import { PageShell } from "@/components/page-shell";
import { dictionaries, type Locale } from "@/i18n/translations";

/** The public site's frame (header, backdrop, footer) around a portal page. */
export function PortalFrame({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <PageShell locale={locale} t={dictionaries[locale]} page="client">{children}</PageShell>;
}

export function PortalLoading() {
  return (
    <section className="gp-page-hero gp-portal" aria-busy="true">
      <div className="gp-page-inner gp-portal-inner">
        <div className="gp-portal-skel gp-portal-skel-title" />
        <div className="gp-portal-grid">{[0, 1].map((i) => <div key={i} className="gp-demo-card gp-portal-skel gp-portal-skel-card" />)}</div>
      </div>
    </section>
  );
}
