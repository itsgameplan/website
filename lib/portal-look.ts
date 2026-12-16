/**
 * What the client portal keeps on <html>: a narrow or wide side bar (`data-cp-nav`, remembered per device) and the welcome
 * after signing in (`data-cp-welcome`, shown once). Used by components/client-portal/portal-motion.tsx, portal-nav.tsx and app/(portal)/portal.css.
 */
export const NAV_KEY = "cp-nav";
export type NavWidth = "wide" | "slim";
export const asNavWidth = (v: unknown): NavWidth => (v === "slim" ? "slim" : "wide");

/** sessionStorage: set when signing in, used up by the next page. */
export const WELCOME_KEY = "cp-welcome";

/** Runs before first paint, so the side bar never jumps and the page never shows before its welcome. */
export const PORTAL_SCRIPT = `try{var h=document.documentElement;if(localStorage.getItem("${NAV_KEY}")==="slim")h.setAttribute("data-${NAV_KEY}","slim");if(sessionStorage.getItem("${WELCOME_KEY}")){sessionStorage.removeItem("${WELCOME_KEY}");if(!matchMedia("(prefers-reduced-motion: reduce)").matches&&h.getAttribute("data-gx-quality-mode")!=="low")h.setAttribute("data-cp-welcome","in")}}catch(e){}`;
