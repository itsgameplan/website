import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, PanelSkeleton } from "@/components/admin/admin-gate";
import { IntelligencePanel } from "@/components/admin/intelligence/intelligence-panel";

export const metadata: Metadata = { title: "Project Intelligence" };

/** All staff: what each person sees is scoped on the server to their projects and their own mailbox. */
export default function IntelligencePage() {
  return <Suspense fallback={<PanelSkeleton />}><AdminGate>{(user) => <IntelligencePanel user={user} />}</AdminGate></Suspense>;
}
