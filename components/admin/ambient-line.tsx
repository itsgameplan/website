"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

type Line = { id: number; d: string; a: string; b: string; leaving: boolean; from?: number };

const W = 1600;
const H = 900;
const rand = (min: number, max: number) => min + Math.random() * (max - min);

/** One smooth wave across the whole screen, in a random shape and a random vivid hue. */
function makeLine(id: number): Line {
  const segments = Math.random() < 0.5 ? 3 : 4;
  const x0 = -120;
  const step = (W + 240) / segments;
  const handle = step * rand(0.38, 0.55);
  // a gentle overall tilt so some lines rise and some fall
  const tilt = rand(-260, 260);
  const y = (i: number) => Math.min(H - 60, Math.max(60, H / 2 + tilt * (i / segments - 0.5) + rand(-300, 300)));
  let prevY = y(0);
  let d = `M ${x0} ${prevY.toFixed(0)}`;
  for (let i = 1; i <= segments; i++) {
    const x = x0 + step * i;
    const ny = y(i);
    if (i === 1) d += ` C ${(x0 + handle).toFixed(0)} ${(prevY + rand(-160, 160)).toFixed(0)}, ${(x - handle).toFixed(0)} ${(ny + rand(-160, 160)).toFixed(0)}, ${x.toFixed(0)} ${ny.toFixed(0)}`;
    else d += ` S ${(x - handle).toFixed(0)} ${(ny + rand(-160, 160)).toFixed(0)}, ${x.toFixed(0)} ${ny.toFixed(0)}`;
    prevY = ny;
  }
  const hue = Math.floor(Math.random() * 360);
  return { id, d, a: `hsl(${hue} 90% 60%)`, b: `hsl(${(hue + 24) % 360} 100% 86%)`, leaving: false };
}

/** Is this click a same-site navigation to another page (so the current line should start dimming now)? */
function navigatesAway(event: MouseEvent, path: string) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return false;
  const url = new URL(link.href, window.location.href);
  return url.origin === window.location.origin && url.pathname !== path;
}

/**
 * The background light: a single continuous line. Every page (a navigation or a reload) gets a new
 * line with a random shape and colour that fades up from nothing; the previous one dims away.
 */
export function AmbientLine() {
  const path = usePathname();
  const [lines, setLines] = useState<Line[]>([]);
  const nextId = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const pathRef = useRef(path);

  // mark every showing line as leaving, fading out from however bright it is right now (no flash)
  const dimAll = (add?: Line) => {
    const now = new Map<number, number>();
    root.current?.querySelectorAll<HTMLElement>(".gx-line[data-id]").forEach((el) => now.set(Number(el.dataset.id), Number(getComputedStyle(el).opacity)));
    setLines((prev) => [...prev.map((line) => (line.leaving ? line : { ...line, leaving: true, from: now.get(line.id) ?? 1 })), ...(add ? [add] : [])]);
  };

  // new page: dim whatever is showing and start a fresh line (random, so only ever on the client)
  useEffect(() => {
    pathRef.current = path;
    const frame = requestAnimationFrame(() => {
      dimAll(makeLine(nextId.current++));
    });
    return () => cancelAnimationFrame(frame);
  }, [path]);

  // drop lines once they have faded out
  useEffect(() => {
    if (!lines.some((line) => line.leaving)) return;
    const timer = setTimeout(() => setLines((prev) => prev.filter((line) => !line.leaving)), 1100);
    return () => clearTimeout(timer);
  }, [lines]);

  // start dimming as soon as a link is clicked (the next page may take a moment), and on reload / leave
  useEffect(() => {
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const onClick = (event: MouseEvent) => {
      if (!navigatesAway(event, pathRef.current)) return;
      const from = pathRef.current;
      dimAll();
      // if the navigation never happens, bring a line back
      clearTimeout(fallback);
      fallback = setTimeout(() => {
        if (pathRef.current === from) setLines((prev) => [...prev, makeLine(nextId.current++)]);
      }, 4000);
    };
    const onUnload = () => root.current?.classList.add("is-unloading");
    const onShow = (event: PageTransitionEvent) => { if (event.persisted) root.current?.classList.remove("is-unloading"); };
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pageshow", onShow);
    return () => {
      clearTimeout(fallback);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  return (
    <div ref={root} className="gx-ambient" aria-hidden="true">
      {lines.map((line) => (
        <div key={line.id} data-id={line.id} className={`gx-line ${line.leaving ? "is-leaving" : ""}`} style={line.leaving ? ({ ["--gx-line-from" as string]: line.from ?? 1 }) : undefined}>
          <svg className="gx-line-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" focusable="false">
            <defs>
              <linearGradient id={`gx-line-${line.id}-g`} x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor={line.a} stopOpacity="0" />
                <stop offset=".22" stopColor={line.a} stopOpacity=".7" />
                <stop offset=".55" stopColor={line.b} stopOpacity="1" />
                <stop offset=".82" stopColor={line.a} stopOpacity=".7" />
                <stop offset="1" stopColor={line.a} stopOpacity="0" />
              </linearGradient>
              <filter id={`gx-line-${line.id}-haze`} x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="34" /></filter>
              <filter id={`gx-line-${line.id}-glow`} x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="8" /></filter>
              <filter id={`gx-line-${line.id}-wisp`} x="-20%" y="-60%" width="140%" height="220%">
                <feTurbulence type="fractalNoise" baseFrequency="0.009 0.035" numOctaves="2" seed={line.id + 3} result="n" />
                <feDisplacementMap in="SourceGraphic" in2="n" scale="46" />
                <feGaussianBlur stdDeviation="12" />
              </filter>
            </defs>
            <g className="gx-line-glow">
              <path d={line.d} stroke={`url(#gx-line-${line.id}-g)`} strokeWidth="120" fill="none" opacity=".26" filter={`url(#gx-line-${line.id}-haze)`} />
              <path className="gx-smoke-wisp" d={line.d} stroke={`url(#gx-line-${line.id}-g)`} strokeWidth="44" fill="none" opacity=".42" filter={`url(#gx-line-${line.id}-wisp)`} />
              <path d={line.d} stroke={`url(#gx-line-${line.id}-g)`} strokeWidth="11" fill="none" opacity=".75" filter={`url(#gx-line-${line.id}-glow)`} />
            </g>
            <path className="gx-line-core" d={line.d} pathLength={1} stroke={`url(#gx-line-${line.id}-g)`} strokeWidth="2" fill="none" strokeLinecap="round" />
          </svg>
        </div>
      ))}
    </div>
  );
}
