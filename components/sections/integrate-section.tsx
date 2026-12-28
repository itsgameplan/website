"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Headphones, Megaphone, Share2, TrendingUp, Truck, Wallet } from "lucide-react";
import { integrateCopy, type Department } from "@/i18n/service-pages";
import type { Locale } from "@/i18n/translations";

/** Each department and the wire from the orb to it, on the wide stage (1200 x 560) and on the phone's (360 x 440). Their places are in gameplan.css. */
const DEPARTMENTS: { id: Department; icon: typeof Megaphone; wide: string; tall: string }[] = [
  { id: "marketing", icon: Megaphone, wide: "M458 186 C380 120 340 76 236 76", tall: "M126 140 C96 118 62 116 62 72" },
  { id: "social", icon: Share2, wide: "M420 280 H176", tall: "M180 116 V56" },
  { id: "sales", icon: TrendingUp, wide: "M458 374 C380 440 340 484 236 484", tall: "M234 140 C264 118 298 116 298 72" },
  { id: "finance", icon: Wallet, wide: "M742 186 C820 120 860 76 964 76", tall: "M126 300 C96 322 62 324 62 368" },
  { id: "support", icon: Headphones, wide: "M780 280 H1024", tall: "M180 324 V384" },
  { id: "operations", icon: Truck, wide: "M742 374 C820 440 860 484 964 484", tall: "M234 300 C264 322 298 324 298 368" },
];
const PAST = 2;

/** /software, inside the screen: the AI as a morphing orb, wired to every department and reporting on the work as it goes. It rests while `covered` by what comes next. */
export function IntegrateSection({ locale, covered }: { locale: Locale; covered: boolean }) {
  const c = integrateCopy[locale];
  const section = useRef<HTMLElement>(null), words = useRef<HTMLSpanElement>(null);
  const orb = useRef<ReturnType<typeof import("@/lib/ai-orb").startOrb>>(undefined);
  // without scripts or motion the third message stands, with the two before it
  const [at, setAt] = useState(PAST);
  const [sighted, setSighted] = useState(false);
  const live = sighted && !covered;
  const { from, text } = c.messages[at % c.messages.length];

  useEffect(() => {
    const el = section.current, canvas = el?.querySelector("canvas");
    if (!el || !canvas) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let gone = false, begun = false;
    const near = new IntersectionObserver(async (all) => {
      if (!all.some((e) => e.isIntersecting)) return;
      near.disconnect();
      try {
        const { startOrb } = await import("@/lib/ai-orb");
        if (gone) return;
        orb.current = startOrb(canvas, still);
        el.dataset.drawn = "";
      } catch { /* no WebGL: the glow drawn in CSS stands in */ }
    }, { rootMargin: "800px 0px" });
    const sight = new IntersectionObserver((all) => {
      const here = all[all.length - 1].isIntersecting;
      if (here) el.dataset.on = "";
      if (here && !begun && !still) { begun = true; setAt(0); }
      setSighted(here && !still);
    }, { threshold: .25 });
    near.observe(el); sight.observe(el);
    return () => { gone = true; near.disconnect(); sight.disconnect(); orb.current?.stop(); orb.current = undefined; };
  }, []);

  useEffect(() => { orb.current?.hold(covered); }, [covered]);

  // types the message out, waits for it to be read, then moves on
  useLayoutEffect(() => {
    const el = words.current;
    if (!live || !el) return;
    let shown = 0, timer = 0;
    el.textContent = "";
    orb.current?.say(at);
    const next = () => {
      el.textContent = text.slice(0, ++shown);
      if (shown < text.length) { timer = window.setTimeout(next, 34); return; }
      orb.current?.rest();
      timer = window.setTimeout(() => setAt(at + 1), 2300);
    };
    timer = window.setTimeout(next, 650);
    return () => { clearTimeout(timer); el.textContent = text; };
  }, [at, live, text]);

  const past = Array.from({ length: PAST }, (_, i) => at - PAST + i).filter((n) => n >= 0);
  const wires = (key: "wide" | "tall", box: string) => (
    <svg className={`gp-now-wires gp-now-${key}`} viewBox={box} aria-hidden="true">
      {DEPARTMENTS.map((d) => <g key={d.id} data-active={d.id === from || undefined}><path d={d[key]} /><path className="gp-now-pulse" d={d[key]} pathLength={1} /></g>)}
    </svg>
  );

  return (
    <section ref={section} className="gp-now" data-live={live || undefined}>
      <header>
        <h2 className="gp-display">{c.title}</h2>
        <p>{c.why}</p>
      </header>
      <div className="gp-now-stage">
        {wires("wide", "0 0 1200 560")}
        {wires("tall", "0 0 360 440")}
        <div className="gp-now-orb" aria-hidden="true"><canvas /></div>
        <ul>
          {DEPARTMENTS.map(({ id, icon: Icon }) => (
            <li key={id} data-at={id} data-active={id === from || undefined}><Icon size={20} strokeWidth={1.7} aria-hidden="true" />{c.departments[id]}</li>
          ))}
        </ul>
      </div>
      <div className="gp-now-feed" aria-hidden="true">
        <div>{past.map((n) => <p key={n}>{c.messages[n % c.messages.length].text}</p>)}</div>
        <p className="gp-now-line"><span ref={words}>{text}</span><i /></p>
        <small>{c.example}</small>
      </div>
      <div className="gp-sr">
        <p>{c.example}</p>
        <ul>{c.messages.map((m) => <li key={m.text}>{c.departments[m.from]}: {m.text}</li>)}</ul>
      </div>
    </section>
  );
}
