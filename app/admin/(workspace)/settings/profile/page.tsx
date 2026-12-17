import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, PanelSkeleton } from "@/components/admin/admin-gate";
import { ChangePassword } from "@/components/admin/settings-panel";
import { NameForm } from "@/components/ui/name-form";

export const metadata: Metadata = { title: "Your profile" };

/** Your own name and password, for every staff member. */
export default function ProfilePage() {
  return (
    <Suspense fallback={<PanelSkeleton />}>
      <AdminGate>
        {(user) => (
          <section className="ga-pad">
            <div className="ga-head"><div><h1>Your profile</h1><p className="ga-muted">{user.email}</p></div></div>
            <div className="ga-stack">
              <div className="ga-card"><NameForm url="/api/admin/me" name={user.name} /></div>
              <ChangePassword />
            </div>
          </section>
        )}
      </AdminGate>
    </Suspense>
  );
}
