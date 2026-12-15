import { Suspense } from "react";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { NewProjectPanel } from "@/components/admin/new-project-panel";

export default function Page() {
  return <Suspense fallback={<AdminLoading />}><AdminGate>{(user) => <section className="ga-pad"><NewProjectPanel user={user} /></section>}</AdminGate></Suspense>;
}
