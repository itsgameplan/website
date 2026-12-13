/**
 * Folder colours (project folders and demo folders). A colour is a hue, 0–359, shown at a fixed saturation and
 * lightness so every folder reads well on the dark panel. A folder without a chosen hue gets one from its id:
 * steps of the golden angle keep neighbouring folders far apart on the colour wheel.
 */
export const autoHue = (id: number) => Math.round((id * 137.508) % 360) % 360;

/** The hue to show: the chosen one, or the automatic one for this folder. */
export const folderHue = (id: number, hue: number | null | undefined) => (typeof hue === "number" ? hue : autoHue(id));

/** Reads a hue from a request: a whole number 0–359, or null / "" to go back to the automatic colour. */
export function parseHue(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d{1,3}$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > 359) throw new RangeError("Colour must be a hue from 0 to 359.");
  return n;
}
