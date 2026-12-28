"use client";

import { useEffect, useRef } from "react";
import { ArtDefs, EqualizerArt } from "@/components/ui/equalizer-art";
import { equalizerCopy } from "@/i18n/service-pages";
import type { Locale } from "@/i18n/translations";

/** /software, inside the screen: what AI can take on, a point on one side and its cartoon on the other. */
export function EqualizerSection({ locale }: { locale: Locale }) {
  const c = equalizerCopy[locale];
  const list = useRef<HTMLOListElement>(null);

  // each picture is switched on as it comes into view, and only moves while it is there
  useEffect(() => {
    const sight = new IntersectionObserver((all) => {
      for (const e of all) {
        const row = e.target as HTMLElement;
        row.toggleAttribute("data-live", e.isIntersecting);
        if (e.isIntersecting) row.dataset.on = "";
      }
    }, { threshold: .22 });
    for (const row of list.current?.children ?? []) sight.observe(row);
    return () => sight.disconnect();
  }, []);

  return (
    <section className="gp-equal">
      <ArtDefs />
      <h2 className="gp-display">{c.title}</h2>
      <ol ref={list}>
        {c.points.map((point, i) => (
          <li key={point.title}>
            <div>
              <span className="gp-mono" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="gp-display">{point.title}</h3>
              <p>{point.desc}</p>
            </div>
            <figure><EqualizerArt scene={i} words={c.art} /></figure>
          </li>
        ))}
      </ol>
    </section>
  );
}
