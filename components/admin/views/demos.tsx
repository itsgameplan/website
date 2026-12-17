import type { AppUser } from "@/lib/permissions";
import { listDemos } from "@/lib/demos";
import { demoScope } from "@/lib/demo-access";
import { listDemoFolders } from "@/lib/demo-folders";
import { DemosPanel } from "@/components/admin/demos-panel";

/** Server half of the page; see views/dashboard.tsx. */
export async function DemosView({ user }: { user: AppUser }) {
  const scope = demoScope(user);
  const [demos, folders] = await Promise.all([listDemos(scope), listDemoFolders(scope)]);
  return <DemosPanel user={user} initial={demos} initialFolders={folders} />;
}
