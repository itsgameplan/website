"use client";

import { useSyncExternalStore } from "react";
import { asBackground, asTheme, BACKGROUND_KEY, THEME_KEY } from "@/lib/admin-theme";

/** A choice kept on <html> (as data-<key>, which the styles read) and in localStorage. Changing it updates this page at once, and other open tabs. */
export function preference<T extends string>(key: string, parse: (v: unknown) => T) {
  const attribute = `data-${key}`;
  const show = (value: T) => document.documentElement.setAttribute(attribute, value);
  const read = () => parse(document.documentElement.getAttribute(attribute));
  const subscribe = (changed: () => void) => {
    const onStorage = (e: StorageEvent) => { if (e.key === key) { show(parse(e.newValue)); changed(); } };
    window.addEventListener(attribute, changed);
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener(attribute, changed); window.removeEventListener("storage", onStorage); };
  };
  return {
    set(value: T) {
      show(value);
      try { localStorage.setItem(key, value); } catch { /* private mode: the choice lasts for this page only */ }
      window.dispatchEvent(new Event(attribute));
    },
    use: () => useSyncExternalStore(subscribe, read, () => parse(null)),
  };
}

export const { set: setTheme, use: useTheme } = preference(THEME_KEY, asTheme);
export const { set: setBackground, use: useBackground } = preference(BACKGROUND_KEY, asBackground);
