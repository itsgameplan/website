import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { GmailCard } from "@/components/admin/intelligence/gmail-card";

export const metadata: Metadata = { title: "Email settings" };

/** Every staff member manages their own Gmail connection here (not admin-only: it is personal). */
export default function EmailSettingsPage() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <AdminGate>
        {() => (
          <section className="ga-pad gx-page gi-page">
            <header className="ga-head gx-rise">
              <div>
                <p className="ga-label">Your settings</p>
                <h1>Email</h1>
                <p className="ga-muted">Connect your own Gmail and choose exactly which mail GamePlan may use for your projects.</p>
              </div>
            </header>
            <GmailCard />
          </section>
        )}
      </AdminGate>
    </Suspense>
  );
}
