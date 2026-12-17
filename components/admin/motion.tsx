"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { currentQuality } from "@/components/admin/quality";

/** True when the visitor asked the OS for less motion. */
function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A number that is right from the first paint, and counts to its new value when it changes. */
export function CountUp({ value, duration = 350, format = (n: number) => Math.round(n).toLocaleString("en-US") }: { value: number; duration?: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const span = reducedMotion() || currentQuality() === "low" ? 0 : duration; // light quality: show the number, skip the count
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const t = span ? Math.min(1, (now - start) / span) : 1;
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(origin + (value - origin) * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
      else from.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return <span className="gx-num">{format(shown)}</span>;
}

/** A progress ring that draws itself in. */
export function Ring({ value, size = 64, stroke = 6, label }: { value: number | null; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value ?? 0));
  return (
    <span className="gx-ring" style={{ width: size, height: size }} role="img" aria-label={label ?? (value == null ? "No tasks yet" : `${pct}% complete`)}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="gx-ring-track" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} className="gx-ring-bar" strokeWidth={stroke}
          strokeDasharray={c} style={{ ["--gx-dash" as string]: `${c}`, ["--gx-off" as string]: `${c * (1 - pct / 100)}` }} />
      </svg>
      <span className="gx-ring-label">{value == null ? "—" : `${pct}%`}</span>
    </span>
  );
}

/** A small area chart that draws in; one point per value. */
export function Sparkline({ values, height = 64, label }: { values: number[]; height?: number; label: string }) {
  const w = 300;
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const pts = values.map((v, i) => [i * step, height - 6 - (v / max) * (height - 14)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg className="gx-spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
      <defs>
        <linearGradient id="gx-spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--ga-amber)" stopOpacity=".42" />
          <stop offset="100%" stopColor="var(--ga-amber)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className="gx-spark-area" d={`${line} L${w},${height} L0,${height} Z`} fill="url(#gx-spark-fill)" />
      <path className="gx-spark-line" d={line} pathLength={1} />
    </svg>
  );
}

/** Adds the stagger index used by .gx-rise children. */
export const rise = (i: number) => ({ ["--i" as string]: Math.min(i, 14) }) as React.CSSProperties;

/** A pie (donut) of parts that draws in, one arc per part, with a label in the middle. */
export function Donut({ parts, size = 150, stroke = 18, label, children }: { parts: { value: number; className: string }[]; size?: number; stroke?: number; label: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  let offset = 0;
  return (
    <span className="gx-donut" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="gx-ring-track" strokeWidth={stroke} />
        {total > 0 && parts.map((p, i) => {
          const len = (c * Math.max(0, p.value)) / total;
          const arc = <circle key={i} cx={size / 2} cy={size / 2} r={r} className={`gx-donut-arc ${p.className}`} strokeWidth={stroke}
            strokeDasharray={`${Math.max(0, len - (parts.length > 1 && len > 2 ? 2 : 0))} ${c}`} strokeDashoffset={-offset} style={{ ["--i" as string]: i }} />;
          offset += len;
          return arc;
        })}
      </svg>
      <span className="gx-donut-label">{children}</span>
    </span>
  );
}
