import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, PanelSkeleton } from "@/components/admin/admin-gate";
import { DashboardView } from "@/components/admin/views/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

export default function Page() {
  return <Suspense fallback={<PanelSkeleton />}><AdminGate>{(user) => <DashboardView user={user} />}</AdminGate></Suspense>;
}
