/**
 * The side panel's width, narrow or wide: kept on <html> as `data-gx-nav` and remembered per device, for the admin and the client
 * portal alike. Used by components/ui/side-panel.tsx and app/admin/side-panel.css.
 */
export const NAV_KEY = "gx-nav";
export type NavWidth = "wide" | "slim";
export const asNavWidth = (v: unknown): NavWidth => (v === "slim" ? "slim" : "wide");

/** Runs before first paint, so the panel never jumps. */
export const NAV_SCRIPT = `try{if(localStorage.getItem("${NAV_KEY}")==="slim")document.documentElement.setAttribute("data-${NAV_KEY}","slim")}catch(e){}`;
