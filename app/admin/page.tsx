import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminGate, AdminLoading } from "@/components/admin/admin-gate";
import { MessagesView } from "@/components/admin/views/messages";

export const metadata: Metadata = { title: "Messages" };

export default function AdminPage() {
  return <Suspense fallback={<AdminLoading />}><AdminGate adminOnly>{() => <MessagesView />}</AdminGate></Suspense>;
}
