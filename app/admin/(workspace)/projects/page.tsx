import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, PanelSkeleton } from "@/components/admin/admin-gate";
import { ProjectsView } from "@/components/admin/views/projects";

export const metadata: Metadata = { title: "Projects" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Reads the address's filters (?status=ACTIVE, ?overdue=1 ...) so the first page of the filtered list is rendered on the server. */
async function ProjectsContent({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) { const first = Array.isArray(value) ? value[0] : value; if (first) query[key] = first; }
  return <AdminGate>{(user) => <ProjectsView user={user} query={query} />}</AdminGate>;
}

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <Suspense fallback={<PanelSkeleton />}><ProjectsContent searchParams={searchParams} /></Suspense>;
}
