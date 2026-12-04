import { Suspense } from "react";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { ProjectDetailPanel } from "@/components/admin/workspace-panels";
async function ProjectContent({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <AdminGate>{(user) => <section className="ga-pad"><ProjectDetailPanel id={id} user={user} /></section>}</AdminGate>; }
export default function Page({ params }: { params: Promise<{ id: string }> }) { return <Suspense fallback={<AdminLoading />}><ProjectContent params={params} /></Suspense>; }
