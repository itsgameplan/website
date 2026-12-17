import { Suspense } from "react";
import { AdminGate, PanelSkeleton } from "@/components/admin/admin-gate";
import { ProjectView } from "@/components/admin/views/project";

async function ProjectContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminGate>{(user) => <ProjectView user={user} id={id} />}</AdminGate>;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<PanelSkeleton />}><ProjectContent params={params} /></Suspense>;
}
