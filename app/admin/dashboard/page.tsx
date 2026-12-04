import { Suspense } from "react";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { DashboardPanel } from "@/components/admin/workspace-panels";
export default function Page() { return <Suspense fallback={<AdminLoading />}><AdminGate>{(user) => <section className="ga-pad"><DashboardPanel user={user} /></section>}</AdminGate></Suspense>; }
