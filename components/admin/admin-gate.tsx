import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { adminSession } from "@/lib/admins";
import { AdminFrame } from "@/components/admin/admin-frame";

/** Only signed-in admins get past this; everyone else goes to the sign-in page. */
export async function AdminGate({ children }: { children: (user: { id: string; name: string; email: string }) => ReactNode }) {
  const session = await adminSession();
  if (!session) redirect("/admin/login");
  const user = { id: session.user.id, name: session.user.name, email: session.user.email };
  return <AdminFrame user={user}>{children(user)}</AdminFrame>;
}

export const AdminLoading = () => <main className="ga-shell"><p className="ga-muted ga-pad">Loading…</p></main>;
