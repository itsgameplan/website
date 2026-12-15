/**
 * How the admin panel looks: a colour theme (`data-gx-theme` on <html>, colours in app/admin/themes.css) and a background
 * (`data-gx-bg`, drawn by components/admin/ambient.tsx). Any background works with any theme.
 */
export const THEMES = [
  { id: "default", label: "Gameplan" },
  { id: "ocean", label: "Blue Ocean" },
  { id: "gold", label: "Golden Champion" },
  { id: "mono", label: "Classic Monotone" },
] as const;
export type Theme = (typeof THEMES)[number]["id"];

export const BACKGROUNDS = [
  { id: "neon", label: "Neon Lines" },
  { id: "ribbon", label: "Glass Ribbon" },
  { id: "dunes", label: "Paper Dunes" },
  { id: "prism", label: "Prism Pyramids" },
  { id: "void", label: "Black Void" },
] as const;
export type Background = (typeof BACKGROUNDS)[number]["id"];

/** The choices are kept per device (localStorage). */
export const THEME_KEY = "gx-theme";
export const BACKGROUND_KEY = "gx-bg";
export const asTheme = (v: unknown): Theme => THEMES.find((t) => t.id === v)?.id ?? "default";
export const asBackground = (v: unknown): Background => BACKGROUNDS.find((b) => b.id === v)?.id ?? "neon";

/** Runs before first paint, so a page never flashes the default look first. */
const ids = (list: readonly { id: string }[]) => list.map((o) => o.id);
export const THEME_SCRIPT = `try{[["${THEME_KEY}",${JSON.stringify(ids(THEMES))}],["${BACKGROUND_KEY}",${JSON.stringify(ids(BACKGROUNDS))}]].forEach(function(p){var v=localStorage.getItem(p[0]);if(p[1].includes(v))document.documentElement.setAttribute("data-"+p[0],v)})}catch(e){}`;
