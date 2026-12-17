/** A person's name as it is stored: one line, no control characters, 1 to 120 characters; null when nothing usable is left. */
export function personName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/[\p{Cc}‪-‮⁦-⁩]/gu, " ").replace(/\s+/g, " ").trim();
  return name && name.length <= 120 ? name : null;
}
