import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { ProductionPanel } from "@/components/admin/production/production-panel";

export const metadata: Metadata = { title: "Production Intelligence" };

/** All staff: the server sends only the projects each person may open, and amounts only where they have finance access. */
export default function ProductionIntelligencePage() {
  return <Suspense fallback={<AdminLoading />}><AdminGate>{() => <ProductionPanel />}</AdminGate></Suspense>;
}
