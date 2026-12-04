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
