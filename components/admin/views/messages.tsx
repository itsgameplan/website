import { listMessages } from "@/lib/admin-data";
import { MessagesPanel } from "@/components/admin/messages-panel";

/** Server half of the page; see views/dashboard.tsx. */
export async function MessagesView() {
  return <MessagesPanel initial={await listMessages({ page: 1, pageSize: 25 })} />;
}
