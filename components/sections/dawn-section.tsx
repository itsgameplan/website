import { useEffect, useRef, useState } from "react";
import { ScrollHint } from "@/components/ui/scroll-hint";
import type { Locale } from "@/i18n/translations";
import { canDraw } from "@/lib/render-quality";

/** Sent by the scene behind the page when the light is there and the title can come; with "flat" if it cannot draw. */
export const LIT = "gp-lit";

const TITLE = { en: ["Welcome to the", "forefront of", "innovation"], ar: ["مرحبًا بكم", "في طليعة", "الابتكار"] };

/**
 * The opening of the home page. It is black until a light breaks past the edge of a sphere (components/ui/home-scene.tsx, behind the page);
 * then the title comes out of the dark beside it. Without 3D it stands on a picture of that.
 */
export function DawnSection({ locale }: { locale: Locale }) {
  const section = useRef<HTMLElement>(null);
  const [lit, setLit] = useState(false);

  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const light = (e?: Event) => { if (e instanceof CustomEvent && e.detail === "flat") el.toggleAttribute("data-flat", true); setLit(true); };
    if (!canDraw()) el.toggleAttribute("data-flat", true);
    const late = setTimeout(() => light(), canDraw() ? 9000 : 0); // the scene may never load
    window.addEventListener(LIT, light);
    // the title leaves before the sphere glides through its place
    const leave = () => el.style.setProperty("--left", String(Math.max(0, Math.min(1, (window.scrollY / window.innerHeight - .1) / .42)).toFixed(3)));
    leave();
    window.addEventListener("scroll", leave, { passive: true });
    return () => { clearTimeout(late); window.removeEventListener(LIT, light); window.removeEventListener("scroll", leave); };
  }, []);

  return (
    <section ref={section} id="home" className="gp-dawn" data-lit={lit || undefined}>
      <div className="gp-dawn-pin">
        <h1 className="gp-display">{TITLE[locale].map((line) => <span key={line}>{line} </span>)}</h1>
      </div>
      <ScrollHint locale={locale} on={lit} />
    </section>
  );
}
