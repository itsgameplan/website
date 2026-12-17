import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminGate, PanelSkeleton } from "@/components/admin/admin-gate";
import { FinanceView } from "@/components/admin/views/finance";
import { canSeeFinance } from "@/lib/permissions";

export const metadata: Metadata = { title: "Finance" };

export default function Page() {
  return (
    <Suspense fallback={<PanelSkeleton />}>
      <AdminGate>{(user) => { if (!canSeeFinance(user)) redirect("/admin/dashboard"); return <FinanceView user={user} />; }}</AdminGate>
    </Suspense>
  );
}
