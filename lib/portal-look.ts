/**
 * The client portal's welcome after signing in, shown once (`data-cp-welcome` on <html>).
 * Used by components/client-portal/portal-motion.tsx and app/(portal)/portal.css.
 */
/** sessionStorage: set when signing in, used up by the next page. */
export const WELCOME_KEY = "cp-welcome";

/** Runs before first paint, so the page never shows before its welcome. */
export const PORTAL_SCRIPT = `try{var h=document.documentElement;if(sessionStorage.getItem("${WELCOME_KEY}")){sessionStorage.removeItem("${WELCOME_KEY}");if(!matchMedia("(prefers-reduced-motion: reduce)").matches&&h.getAttribute("data-gx-quality-mode")!=="low")h.setAttribute("data-cp-welcome","in")}}catch(e){}`;
