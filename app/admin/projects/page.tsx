import { Suspense } from "react";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { ProjectsPanel } from "@/components/admin/workspace-panels";
export default function Page() { return <Suspense fallback={<AdminLoading />}><AdminGate>{(user) => <section className="ga-pad"><ProjectsPanel user={user} /></section>}</AdminGate></Suspense>; }
