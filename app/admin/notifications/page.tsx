import { Suspense } from "react";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { NotificationsPanel } from "@/components/admin/notifications-panel";
export default function Page() { return <Suspense fallback={<AdminLoading />}><AdminGate>{() => <NotificationsPanel />}</AdminGate></Suspense>; }
