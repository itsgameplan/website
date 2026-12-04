import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { FinancePanel } from "@/components/admin/workspace-panels";
import { requireFinanceAccess } from "@/lib/permissions";
async function FinanceContent() { const allowed = await requireFinanceAccess().then(() => true).catch(() => false); if (!allowed) redirect("/admin/dashboard"); return <AdminGate>{(user) => <section className="ga-pad"><FinancePanel user={user} /></section>}</AdminGate>; }
export default function Page() { return <Suspense fallback={<AdminLoading />}><FinanceContent /></Suspense>; }
