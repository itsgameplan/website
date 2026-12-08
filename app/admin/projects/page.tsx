import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { ProjectsView } from "@/components/admin/views";

export const metadata: Metadata = { title: "Projects" };

export default function Page() {
  return <Suspense fallback={<AdminLoading />}><AdminGate>{(user) => <ProjectsView user={user} />}</AdminGate></Suspense>;
}
