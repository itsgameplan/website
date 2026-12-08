import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { DemosView } from "@/components/admin/views";

export const metadata: Metadata = { title: "Demos" };

export default function DemosPage() {
  return <Suspense fallback={<AdminLoading />}><AdminGate adminOnly>{() => <DemosView />}</AdminGate></Suspense>;
}
