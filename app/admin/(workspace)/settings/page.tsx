import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, PanelSkeleton } from "@/components/admin/admin-gate";
import { SettingsPanel } from "@/components/admin/settings-panel";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <Suspense fallback={<PanelSkeleton />}>
      <AdminGate adminOnly>{(user) => <SettingsPanel me={user} />}</AdminGate>
    </Suspense>
  );
}
