/** Convert a user-entered whole-unit amount to exact integer minor units. */
export function majorToMinor(raw: string): string {
  const value = raw.trim();
  if (!/^(0|[1-9]\d{0,12})(?:\.(\d{1,2}))?$/.test(value)) throw new Error("Enter a nonnegative amount with up to two decimal places.");
  const [whole, fraction = ""] = value.split(".");
  return (BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0") || "0")).toString();
}

/** Use an ungrouped value in edit controls so it can be submitted unchanged. */
export function minorToMajor(value: unknown): string {
  const amount = BigInt(String(value ?? 0));
  const absolute = amount < BigInt(0) ? -amount : amount;
  return `${amount < BigInt(0) ? "-" : ""}${absolute / BigInt(100)}.${String(absolute % BigInt(100)).padStart(2, "0")}`;
}

/** Whole-percent share of `part` in `whole` (both minor units), floored, exact (BigInt, no floats); null when `whole` is not positive. */
export function percentOf(part: unknown, whole: unknown): number | null {
  const w = BigInt(String(whole ?? 0));
  if (w <= BigInt(0)) return null;
  const p = BigInt(String(part ?? 0));
  const share = (p * BigInt(100)) / w;
  return Number(share < BigInt(0) ? BigInt(0) : share > BigInt(100) ? BigInt(100) : share);
}

/**
 * The amount typed in a money field as exact minor units, or null when it is not a valid amount (empty, negative,
 * more than two decimals, not a number). Accepts a comma as decimal mark and thousands separators ("1,250.50").
 */
export function parseMoneyInput(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s_]/g, "").replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!cleaned) return null;
  try { return majorToMinor(cleaned); } catch { return null; }
}
