import type { AppUser } from "@/lib/permissions";
import { financeReport } from "@/lib/admin-data";
import { FinancePanel } from "@/components/admin/finance-panel";

/** Server half of the page; see views/dashboard.tsx. */
export async function FinanceView({ user }: { user: AppUser }) {
  return <FinancePanel user={user} initial={await financeReport(user, {})} />;
}
