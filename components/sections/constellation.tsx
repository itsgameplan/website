"use client";

import { type CSSProperties, type PointerEvent, type Ref, useRef, useState } from "react";
import { skyCopy, type Star } from "@/i18n/service-pages";
import type { Locale } from "@/i18n/translations";

/** Where each star stands in the field, in percent: in wide windows, and in upright ones; and on which side its name is. */
const STARS: { id: Star; at: [number, number]; upright: [number, number]; side: "right" | "below" }[] = [
  { id: "marketing", at: [0, 38], upright: [6, 30], side: "below" },
  { id: "sales", at: [14, 2], upright: [27, 0], side: "right" },
  { id: "operations", at: [40, 49], upright: [42, 46], side: "right" },
  { id: "technology", at: [80, 0], upright: [70, 11], side: "right" },
  { id: "finance", at: [100, 54], upright: [84, 50], side: "right" },
  { id: "success", at: [83, 87], upright: [70, 82], side: "below" },
  { id: "product", at: [50, 100], upright: [43, 100], side: "below" },
  { id: "people", at: [17, 91], upright: [11, 78], side: "below" },
];
/** Which stars are joined, in the order the lines are drawn. */
const LINES: [Star, Star][] = [
  ["marketing", "sales"], ["sales", "operations"], ["operations", "technology"], ["technology", "finance"],
  ["finance", "success"], ["success", "product"], ["product", "people"], ["people", "operations"],
];
const star = (id: Star) => STARS.find((s) => s.id === id)!;

/** The sky over /operations: every star is a department. Whoever points anywhere among them reaches for the nearest one, and reads why to hand it over. */
export function Constellation({ locale, ref, onReach }: { locale: Locale; ref: Ref<HTMLDivElement>; onReach: () => void }) {
  const field = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState<Star>("operations");
  const t = skyCopy[locale];

  /** Lights the star nearest to this point, and draws a line to it from there. */
  const reach = (e: PointerEvent, line: boolean) => {
    const box = field.current?.getBoundingClientRect();
    if (!field.current || !box) return;
    const x = e.clientX - box.left, y = e.clientY - box.top;
    // the words beside the field are left in peace
    if (x < -40 || x > box.width + 90 || y < -90 || y > box.height + 110) { delete field.current.dataset.pointing; return; }
    let best: Star = on, nearest = Infinity, to = [0, 0];
    for (const button of field.current.querySelectorAll<HTMLElement>("[data-star]")) {
      const sx = button.offsetLeft + button.offsetWidth / 2, sy = button.offsetTop + button.offsetHeight / 2, far = Math.hypot(sx - x, sy - y);
      if (far < nearest) { nearest = far; best = button.dataset.star as Star; to = [sx, sy]; }
    }
    if (best !== on) setOn(best);
    if (!line) return;
    for (const l of field.current.querySelectorAll(".gp-stars-reach")) {
      l.setAttribute("x1", String(x)); l.setAttribute("y1", String(y)); l.setAttribute("x2", String(to[0])); l.setAttribute("y2", String(to[1]));
    }
    field.current.dataset.pointing = "";
  };

  return (
    <div ref={ref} className="gp-point" onPointerMove={(e) => { if (e.pointerType === "mouse") reach(e, true); }} onPointerLeave={() => delete field.current?.dataset.pointing} onPointerUp={(e) => { if (e.pointerType !== "mouse") reach(e, false); }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/services/operations-sky.webp" alt="" loading="lazy" />
      <h2>{t.title}</h2>
      <div ref={field} className="gp-stars">
        {(["at", "upright"] as const).map((shape) => (
          <svg key={shape} aria-hidden="true">
            {LINES.map(([a, b], i) => {
              const [x1, y1] = star(a)[shape], [x2, y2] = star(b)[shape];
              return <line key={a + b} x1={`${x1}%`} y1={`${y1}%`} x2={`${x2}%`} y2={`${y2}%`} pathLength={1} data-on={a === on || b === on || undefined} style={{ "--i": i } as CSSProperties} />;
            })}
            <line className="gp-stars-reach" />
          </svg>
        ))}
        {STARS.map(({ id, at, upright, side }, i) => (
          <button key={id} type="button" className="gp-star" data-star={id} data-side={side} data-on={id === on || undefined} aria-pressed={id === on} onClick={() => setOn(id)} onFocus={() => { setOn(id); onReach(); }}
            style={{ "--x": `${at[0]}%`, "--y": `${at[1]}%`, "--ux": `${upright[0]}%`, "--uy": `${upright[1]}%`, "--i": i } as CSSProperties}>
            <i /><span>{t.stars[id].name}</span>
          </button>
        ))}
      </div>
      <div className="gp-point-more">
        <div className="gp-point-star" aria-live="polite">
          <div key={on}><small>{t.stars[on].name}</small><b>{t.stars[on].claim}</b><p>{t.stars[on].text}</p></div>
        </div>
        <strong>{t.label}</strong>
        <ul>{t.points.map((point) => <li key={point.title}><b>{point.title}</b><p>{point.text}</p></li>)}</ul>
      </div>
    </div>
  );
}
