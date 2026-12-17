import { Suspense, type ReactNode } from "react";
import { FrameLoading, WorkspaceFrame } from "@/components/admin/admin-gate";

/** The side panel and top bar stay while the pages next to them change. Every page checks access for itself (AdminGate). */
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<FrameLoading />}><WorkspaceFrame>{children}</WorkspaceFrame></Suspense>;
}
