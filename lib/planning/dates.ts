/** Does the text state this day? Checks the usual ways to write it (any order of day and month), in English, French and Arabic. */
const LOCALES = ["en-GB", "fr-FR", "ar-EG", "ar-SA-u-ca-gregory"];
const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
export function mentionsDate(text: string, iso: string) {
  const [y, m, d] = iso.split("-").map(Number), at = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(at.getTime())) return false;
  const t = latin(text).toLowerCase(), num = (n: number) => `0?${n}`, sep = "\\s*[-/.]\\s*", yy = `(?:${y}|${String(y).slice(2)})`;
  const has = (p: string) => new RegExp(`(?<!\\d)${p}(?!\\d)`, "u").test(t);
  if (has(`${y}${sep}${num(m)}${sep}${num(d)}`) || has(`${num(d)}${sep}${num(m)}${sep}${yy}`) || has(`${num(m)}${sep}${num(d)}${sep}${yy}`)) return true;
  // a date written with another year is another date; without a year it counts
  for (const locale of LOCALES) for (const month of ["long", "short"] as const) {
    const name = new Intl.DateTimeFormat(locale, { month, timeZone: "UTC" }).format(at).toLowerCase().replace(/\./g, "").replace(/[^\p{L}\p{M} ]/gu, "").trim();
    if (!name) continue;
    const year = `(?!,?\\s*(?!${y})(?:19|20)\\d\\d)`;
    if (has(`${num(d)}(?:st|nd|rd|th|er)?(?:\\s+of)?[\\s-]+(?:de\\s+)?${name}(?!\\p{L})\\.?${year}`) || new RegExp(`(?<!\\p{L})${name}\\.?\\s+${num(d)}(?:st|nd|rd|th)?(?!\\d)${year}`, "u").test(t)) return true;
  }
  return false;
}
