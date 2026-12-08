import { useId } from "react";

/**
 * A ribbon of light: a soft, smoky glow around a thin bright core, drawn along one curve.
 * Purely decorative (aria-hidden); position and size come from the className.
 */
export function Smoke({ className = "", d = "M-20 330 C 180 330, 300 250, 430 170 S 700 30, 860 -10", hue = "amber" }: { className?: string; d?: string; hue?: "amber" | "violet" }) {
  const id = useId().replace(/:/g, "");
  const [a, b] = hue === "violet" ? ["#8f7bff", "#d9cfff"] : ["#d8a45d", "#ffe2b8"];
  return (
    <svg className={`gx-smoke ${className}`} viewBox="0 0 840 360" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-g`} x1="0" x2="1" y1="1" y2="0">
          <stop offset="0" stopColor={a} stopOpacity="0" />
          <stop offset=".45" stopColor={a} stopOpacity=".55" />
          <stop offset=".72" stopColor={b} stopOpacity="1" />
          <stop offset="1" stopColor={a} stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}-haze`} x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="26" /></filter>
        <filter id={`${id}-glow`} x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="7" /></filter>
        <filter id={`${id}-wisp`} x="-30%" y="-60%" width="160%" height="220%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.04" numOctaves="2" seed="7" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="38" />
          <feGaussianBlur stdDeviation="10" />
        </filter>
      </defs>
      <path d={d} stroke={`url(#${id}-g)`} strokeWidth="90" fill="none" opacity=".28" filter={`url(#${id}-haze)`} />
      <path className="gx-smoke-wisp" d={d} stroke={`url(#${id}-g)`} strokeWidth="34" fill="none" opacity=".45" filter={`url(#${id}-wisp)`} />
      <path d={d} stroke={`url(#${id}-g)`} strokeWidth="9" fill="none" opacity=".75" filter={`url(#${id}-glow)`} />
      <path className="gx-smoke-core" d={d} stroke={`url(#${id}-g)`} strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  );
}
