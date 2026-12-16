import { formatPico, LEVEL_LABELS, spendUnknown, tokensUnknown, type Money } from "@/lib/telemetry/metrics";
import type { PortfolioRow } from "@/lib/telemetry/reporting";

/** The portfolio table without its markup: searching, sorting, paging, and which projects need a look. Pure, so it is tested. */

type Value = number | string | null;
/** Money sorts within its currency: 100 EUR is neither more nor less than 100 USD. */
type Amount = { currency: string; value: bigint } | null;
const first = (list: Money[] | null | undefined): Amount => (list?.length ? { currency: list[0].currency, value: BigInt(list[0].pico) } : null);
/** Is it unknown how much of the money budget is used? */
export const unknownSpend = (m: PortfolioRow["month"]) => Boolean(m.finance?.money && spendUnknown(m, m.finance.money.used));
const budget = (r: PortfolioRow, key: "budget" | "remaining" | "projected"): Amount => { const m = r.month.finance?.money, value = m?.[key]; return value ? { currency: r.month.finance!.budget!.currency, value: BigInt(value) } : null; };
const LEVELS = ["LOW", "MEDIUM", "HIGH", "COMPLEX"];

export const SORTS = {
  title: ["Project", (r) => r.title.toLowerCase()], client: ["Client", (r) => r.client.toLowerCase()], complexity: ["AI level", (r) => LEVELS.indexOf(r.complexity)], state: ["Status", (r) => r.state],
  apps: ["Applications", (r) => r.deployments.active], calls: ["Calls", (r) => r.usage?.calls ?? null], tokens: ["Tokens", (r) => r.usage?.tokens ?? null], cost: ["Spend", (r) => first(r.usage?.cost)],
  budget: ["Budget", (r) => budget(r, "budget")], remaining: ["Budget left", (r) => (unknownSpend(r.month) ? null : budget(r, "remaining"))], used: ["Budget used", (r) => (unknownSpend(r.month) ? null : r.month.finance?.money?.percent ?? null)], projected: ["Expected", (r) => budget(r, "projected") ?? first(r.month.finance?.projected)],
  last: ["Last data", (r) => r.lastReceived],
} satisfies Record<string, [string, (r: PortfolioRow) => Value | Amount]>;
export type SortKey = keyof typeof SORTS;
export const isSort = (v: string | null): v is SortKey => v !== null && Object.hasOwn(SORTS, v);

function compare(a: Value | Amount, b: Value | Amount, sign: 1 | -1): number {
  // unknown always last, in both directions
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  if (typeof a === "object" && typeof b === "object") return a.currency !== b.currency ? a.currency.localeCompare(b.currency) : sign * (a.value === b.value ? 0 : a.value > b.value ? 1 : -1);
  return sign * (typeof a === "string" ? a.localeCompare(String(b)) : Number(a) - Number(b));
}
export const PAGE_SIZE = 25;
export function portfolio(rows: readonly PortfolioRow[], { q = "", sort = "title", desc = false, page = 1 }: { q?: string; sort?: SortKey; desc?: boolean; page?: number }) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), found = rows.filter((r) => words.every((w) => `${r.title} ${r.client}`.toLowerCase().includes(w)));
  const value = SORTS[sort][1], sorted = [...found].sort((a, b) => compare(value(a), value(b), desc ? -1 : 1) || a.title.localeCompare(b.title) || Number(a.id) - Number(b.id));
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE)), at = Math.min(Math.max(1, page), pages);
  return { rows: sorted.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE), found: sorted.length, pages, page: at };
}

export type Concern = { level: 0 | 1 | 2; text: string; view: "budgets" | "setup" };
/** What is worth a look in one project, the most pressing first. 0 = act, 1 = watch, 2 = know. */
export function concerns(r: PortfolioRow): Concern[] {
  const list: Concern[] = [], f = r.month.finance, add = (level: Concern["level"], text: string, view: Concern["view"]) => list.push({ level, text, view });
  for (const [b, what] of [[unknownSpend(r.month) ? null : f?.money, "AI budget"], [r.month.tokenBudget && tokensUnknown(r.month, r.month.tokenBudget.used) ? null : r.month.tokenBudget, "token budget"]] as const) {
    if (!b) continue;
    if (b.level !== "OK") add(b.level === "EXCEEDED" || b.level === "REACHED" ? 0 : 1, `${LEVEL_LABELS[b.level]}: ${b.percent === null ? "in use" : `${Math.floor(b.percent)}%`} of the month's ${what}`, "budgets");
    if (b.level !== "EXCEEDED" && b.variance && BigInt(b.variance) > BigInt(0)) add(1, what === "AI budget" ? `Heading for ${formatPico(b.projected!, f!.budget!.currency)} this month, over its AI budget` : "Heading over the month's token budget", "budgets");
  }
  const others = f?.budget ? f.spent.filter((m) => m.currency !== f.budget!.currency && BigInt(m.pico) > BigInt(0)) : [];
  if (others.length) add(1, `${others.map((m) => formatPico(m.pico, m.currency)).join(" and ")} not counted against the ${f!.budget!.currency} budget`, "budgets");
  if (r.refused) add(0, "The last events were refused", "setup");
  if (r.state === "STALE") add(1, "An application stopped sending data", "setup");
  if (r.month.unpriced) add(1, `${r.month.unpriced.toLocaleString("en-US")} ${r.month.unpriced === 1 ? "call has" : "calls have"} no known price this month`, "budgets");
  if (r.state === "AWAITING") add(2, "Waiting for the first event", "setup");
  if (r.state === "NO_DEPLOYMENT") add(2, "No application connected here", "setup");
  return list.sort((a, b) => a.level - b.level);
}
