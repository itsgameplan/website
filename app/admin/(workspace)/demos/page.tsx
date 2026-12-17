import { Suspense } from "react";
import { redirect } from "next/navigation";
import { canUseDemos } from "@/lib/permissions";
import type { Metadata } from "next";
import { AdminGate, PanelSkeleton } from "@/components/admin/admin-gate";
import { DemosView } from "@/components/admin/views/demos";

export const metadata: Metadata = { title: "Demos" };

export default function DemosPage() {
  return <Suspense fallback={<PanelSkeleton />}><AdminGate>{(user) => { if (!canUseDemos(user)) redirect("/admin/dashboard"); return <DemosView user={user} />; }}</AdminGate></Suspense>;
}
