import { Suspense } from "react";
import { AdminGate, PanelSkeleton } from "@/components/admin/admin-gate";
import { NotificationsPanel } from "@/components/admin/notifications-panel";
export default function Page() { return <Suspense fallback={<PanelSkeleton />}><AdminGate>{() => <NotificationsPanel />}</AdminGate></Suspense>; }
