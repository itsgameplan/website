import { Suspense } from "react";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { NotificationsPanel } from "@/components/admin/workspace-panels";
export default function Page() { return <Suspense fallback={<AdminLoading />}><AdminGate>{() => <section className="ga-pad"><NotificationsPanel /></section>}</AdminGate></Suspense>; }
