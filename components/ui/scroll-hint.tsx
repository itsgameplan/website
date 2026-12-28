"use client";

import { useEffect, useState } from "react";
import { scrollHint } from "@/i18n/service-pages";
import type { Locale } from "@/i18n/translations";

/**
 * The line at the foot of an opening that says how to go on. It comes when the picture is ready (`on`), and goes as soon as someone scrolls.
 * It belongs directly in the section that starts at the top of the page.
 */
export function ScrollHint({ locale, on }: { locale: Locale; on: boolean }) {
  const [begun, setBegun] = useState(false);
  useEffect(() => {
    const look = () => setBegun(window.scrollY > window.innerHeight * .04);
    look();
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, []);
  return <p className="gp-begin" data-on={on || undefined} data-begun={begun || undefined}>{scrollHint[locale]}</p>;
}
