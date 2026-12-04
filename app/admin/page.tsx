import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { MessagesPanel } from "@/components/admin/messages-panel";

export const metadata: Metadata = { title: "Messages" };

export default function AdminPage() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <AdminGate adminOnly>{() => <MessagesPanel />}</AdminGate>
    </Suspense>
  );
}
