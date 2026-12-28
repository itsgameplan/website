"use client";

import { ArrowRight } from "lucide-react";
import { type CSSProperties, type Ref, useCallback, useEffect, useRef, useState } from "react";
import { sportCopy } from "@/i18n/service-pages";
import type { Locale } from "@/i18n/translations";
import { drawBall, roll, START_TURN } from "@/lib/football";
import { DAWN, DETAIL, type Frame, onScreen, PITCH, pitchFrame } from "@/lib/pitch-frame";

/** Where the ball is played, from the back to the front, on the ground of lib/pitch-frame.ts. */
const SPOTS: [number, number][] = [[425, 473], [628, 306], [684, 640], [850, 473], [1040, 306], [1236, 473]];
const GOAL: [number, number] = [1364, 471];
const LAST = SPOTS.length - 1;

/**
 * Sport on /operations: a pitch from above, and what Gameplan runs as six positions on it. At each stands one of our people next to one of the
 * client's. The ball is passed to whichever position is chosen; at the last one, the handover, our people leave and the client's own score.
 */
export function SportPitch({ locale, ref, onReach }: { locale: Locale; ref: Ref<HTMLDivElement>; onReach: () => void }) {
  const field = useRef<HTMLDivElement>(null), ball = useRef<HTMLDivElement>(null);
  const state = useRef({ x: 0, y: 0, turn: START_TURN, frame: 0, shot: 0 });
  const [view, setView] = useState<{ w: number; h: number; frame: Frame } | null>(null);
  const [{ on, from }, setPlay] = useState({ on: 0, from: 0 });
  const t = sportCopy[locale];

  useEffect(() => {
    const box = field.current; if (!box) return;
    const fit = () => { const w = box.clientWidth, h = box.clientHeight; if (w && h) setView({ w, h, frame: pitchFrame(w, h, getComputedStyle(box).direction === "rtl") }); };
    const watch = new ResizeObserver(fit); watch.observe(box);
    return () => watch.disconnect();
  }, []);

  const put = useCallback((x: number, y: number) => {
    const s = state.current, box = ball.current, canvas = box?.querySelector("canvas"); if (!box || !canvas) return;
    const wide = box.offsetWidth, sharp = Math.round(wide * Math.min(2, window.devicePixelRatio || 1));
    if (canvas.width !== sharp) canvas.width = canvas.height = sharp;
    s.turn = roll(s.turn, x - s.x, y - s.y, wide / 2); s.x = x; s.y = y;
    box.style.transform = `translate(${x}px, ${y}px)`;
    // the sun of the painting is low, at its upper left
    drawBall(canvas, s.turn, view?.frame.turned ? [-.45, .55, .8] : [-.55, -.45, .8]);
  }, [view]);

  /** The ball lies in front of the two who have it. */
  const feet = useCallback((i: number): [number, number] => {
    if (!view) return [0, 0];
    const [x, y] = onScreen(view.frame, view.w, view.h, ...SPOTS[i]), ahead = (ball.current?.offsetWidth ?? 24) * 1.5;
    return view.frame.turned ? [x, y - ahead] : [x + ahead * 1.3, y];
  }, [view]);

  const shown = useRef({ on: -1, view });
  useEffect(() => {
    if (!view) return;
    const s = state.current, was = shown.current; shown.current = { on, view };
    cancelAnimationFrame(s.frame); clearTimeout(s.shot);
    const goal = onScreen(view.frame, view.w, view.h, ...GOAL);
    const jump = was.on < 0 || was.view !== view || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (jump) { put(...(on === LAST ? goal : feet(on))); return; }
    const kick = (to: [number, number], done?: () => void) => {
      const x = s.x, y = s.y, time = 320 + Math.hypot(to[0] - x, to[1] - y) * 1.15, begun = performance.now();
      const step = (now: number) => {
        const p = Math.min(1, Math.max(0, (now - begun) / time)), k = 1 - Math.pow(1 - p, 2.6);
        put(x + (to[0] - x) * k, y + (to[1] - y) * k);
        if (p < 1) s.frame = requestAnimationFrame(step); else done?.();
      };
      s.frame = requestAnimationFrame(step);
    };
    kick(feet(on), on === LAST ? () => { s.shot = window.setTimeout(() => kick(goal), 260); } : undefined);
    return () => { cancelAnimationFrame(s.frame); clearTimeout(s.shot); };
  }, [on, view, put, feet]);

  const pass = (i: number) => setPlay((now) => (now.on === i ? now : { on: i, from: now.on }));
  const at = SPOTS.map((spot) => (view ? onScreen(view.frame, view.w, view.h, ...spot) : [0, 0]));
  // the legend stands over the middle of the pitch's upper edge
  const legend = view ? onScreen(view.frame, view.w, view.h, ...(view.frame.turned ? [PITCH.right, (PITCH.top + PITCH.bottom) / 2] : [(PITCH.left + PITCH.right) / 2, PITCH.top]) as [number, number]) : [0, 0];
  const ground = view && (({ frame: f, w, h }) => ({
    width: DAWN.wide / f.unit, height: DAWN.tall / f.unit,
    transform: f.turned ? `matrix(0, -1, 1, 0, ${(-DAWN.top - f.y) / f.unit + w / 2}, ${(DAWN.left + f.x) / f.unit + h / 2})` : `translate(${(-DAWN.left - f.x) / f.unit + w / 2}px, ${(-DAWN.top - f.y) / f.unit + h / 2}px)`,
  }))(view);

  return (
    <div ref={ref} className="gp-sport" data-ready={view ? "" : undefined} data-turned={view?.frame.turned || undefined} data-handover={on === LAST || undefined}>
      <div ref={field} className="gp-sport-field">
        {ground && (
          <div className="gp-sport-ground" style={ground} aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/services/operations-dawn.webp" alt="" loading="lazy" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/services/operations-pitch.webp" alt="" loading="lazy" style={{ left: `${((DAWN.left + DETAIL[0]) / DAWN.wide) * 100}%`, top: `${((DAWN.top + DETAIL[1]) / DAWN.tall) * 100}%`, width: `${(DETAIL[2] / DAWN.wide) * 100}%`, height: `${(DETAIL[3] / DAWN.tall) * 100}%` }} />
          </div>
        )}
        <div className="gp-sport-play">
          <svg aria-hidden="true">
            {at.slice(1).map(([x, y], i) => <line key={i} x1={at[i][0]} y1={at[i][1]} x2={x} y2={y} />)}
            {from !== on && <line key={`${from}-${on}`} className="gp-sport-pass" x1={at[from][0]} y1={at[from][1]} x2={at[on][0]} y2={at[on][1]} pathLength={1} />}
          </svg>
          {t.plays.map((play, i) => (
            <button key={play.name} type="button" className="gp-spot" data-on={i === on || undefined} aria-pressed={i === on} style={{ left: at[i][0], top: at[i][1], "--i": i } as CSSProperties}
              onClick={() => pass(i)} onPointerEnter={(e) => { if (e.pointerType === "mouse") pass(i); }} onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) { pass(i); onReach(); } }}>
              <i className="gp-us" /><i className="gp-them" /><span>{play.name}</span>
            </button>
          ))}
          <p className="gp-sport-who" style={{ left: legend[0], top: legend[1] }} aria-hidden="true"><span><i className="gp-us" />{t.us}</span><span><i className="gp-them" />{t.them}</span></p>
          <div ref={ball} className="gp-ball" aria-hidden="true"><canvas /></div>
        </div>
      </div>
      <div className="gp-sport-text">
        <h2>{t.title}</h2>
        <p>{t.intro}</p>
      </div>
      <div className="gp-sport-now">
        <div aria-live="polite"><div key={on}><b>{t.plays[on].name}</b><p>{t.plays[on].text}</p></div></div>
        <button type="button" onClick={() => pass((on + 1) % SPOTS.length)}>{t.pass}<ArrowRight size={17} aria-hidden="true" /></button>
      </div>
    </div>
  );
}
