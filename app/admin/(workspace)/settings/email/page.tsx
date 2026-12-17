import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, PanelSkeleton } from "@/components/admin/admin-gate";
import { GmailCard } from "@/components/admin/intelligence/gmail-card";
import { BackButton } from "@/components/admin/back-button";

export const metadata: Metadata = { title: "Email settings" };

/** Every staff member manages their own Gmail connection here (not admin-only: it is personal). */
export default function EmailSettingsPage() {
  return (
    <Suspense fallback={<PanelSkeleton />}>
      <AdminGate>
        {() => (
          <section className="ga-pad gx-page gi-page">
            <BackButton fallback="/admin/settings?tab=integrations" label="Back to integrations" />
            <header className="ga-head gx-rise">
              <div>
                <h1>Email</h1>
              </div>
            </header>
            <GmailCard />
          </section>
        )}
      </AdminGate>
    </Suspense>
  );
}
