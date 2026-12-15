import { useId, type ReactNode } from "react";

/**
 * A ribbon of light: a soft, smoky glow around a thin bright core, drawn along one curve.
 * Purely decorative (aria-hidden); position and size come from the className.
 *
 * It is three stacked layers so the browser filters each one once: the blurred glow never changes, the wisp is
 * moved as a whole layer (not re-filtered every frame), and the core draws itself in without touching the blurs.
 */
export function Smoke({ className = "", d = "M-20 330 C 180 330, 300 250, 430 170 S 700 30, 860 -10", hue = "amber" }: { className?: string; d?: string; hue?: "amber" | "violet" }) {
  const id = useId().replace(/:/g, "");
  const [a, b] = hue === "violet" ? ["rgb(var(--c-violet-lo))", "rgb(var(--c-violet-pale))"] : ["rgb(var(--c-accent))", "rgb(var(--c-accent-pale))"];
  const layer = (key: string, cls: string, children: ReactNode) => (
    <svg className={`gx-smoke-layer ${cls}`} viewBox="0 0 840 360" preserveAspectRatio="none" focusable="false">
      <defs>
        <linearGradient id={`${id}-${key}`} x1="0" x2="1" y1="1" y2="0">
          <stop offset="0" style={{ stopColor: a }} stopOpacity="0" />
          <stop offset=".45" style={{ stopColor: a }} stopOpacity=".55" />
          <stop offset=".72" style={{ stopColor: b }} stopOpacity="1" />
          <stop offset="1" style={{ stopColor: a }} stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}-haze`} x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="26" /></filter>
        <filter id={`${id}-glow`} x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="7" /></filter>
        <filter id={`${id}-wisp`} x="-30%" y="-60%" width="160%" height="220%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.04" numOctaves="2" seed="7" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="38" />
          <feGaussianBlur stdDeviation="10" />
        </filter>
      </defs>
      {children}
    </svg>
  );
  return (
    <span className={`gx-smoke ${className}`} aria-hidden="true">
      {layer("g0", "", <>
        <path d={d} stroke={`url(#${id}-g0)`} strokeWidth="90" fill="none" opacity=".28" filter={`url(#${id}-haze)`} />
        <path d={d} stroke={`url(#${id}-g0)`} strokeWidth="9" fill="none" opacity=".75" filter={`url(#${id}-glow)`} />
      </>)}
      {layer("g1", "gx-smoke-wisp", <path d={d} stroke={`url(#${id}-g1)`} strokeWidth="34" fill="none" filter={`url(#${id}-wisp)`} />)}
      {layer("g2", "", <path className="gx-smoke-core" d={d} stroke={`url(#${id}-g2)`} strokeWidth="1.6" fill="none" strokeLinecap="round" />)}
    </span>
  );
}
