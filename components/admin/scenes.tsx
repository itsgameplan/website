import type { CSSProperties } from "react";
import type { Background } from "@/lib/admin-theme";
import { dunes, H, prism, ribbon, voidGlow } from "@/lib/admin-scenes";

/**
 * The still backgrounds, drawn once as plain shapes (no filters) and then only moved, scaled or faded by the browser.
 * Entrances and exits are CSS transitions in app/admin/backgrounds.css; `--i` staggers the parts.
 */
export type Scene = { kind: Exclude<Background, "neon">; w: number; shape: ReturnType<typeof ribbon> | ReturnType<typeof dunes> | ReturnType<typeof prism> | ReturnType<typeof voidGlow> };
const SHAPES = { ribbon, dunes, prism, void: () => voidGlow() };

/** A new random scene, as wide as this window is. */
export function makeScene(kind: Scene["kind"]): Scene {
  const w = Math.round(H * Math.min(2.6, Math.max(0.42, window.innerWidth / window.innerHeight)));
  return { kind, w, shape: SHAPES[kind](w) };
}

const nth = (i: number, more?: CSSProperties) => ({ ["--i" as string]: i, ...more });
const at = (x: number, y: number): CSSProperties => ({ transformOrigin: `${x.toFixed(0)}px ${y.toFixed(0)}px` });
const HUES = [0, 28, 52, 130, 190, 225, 275];

export function SceneView({ id, scene }: { id: number; scene: Scene }) {
  const svg = { className: "gx-bg-layer", viewBox: `0 0 ${scene.w} ${H}`, preserveAspectRatio: "xMidYMax slice", focusable: false } as const;
  if (scene.kind === "ribbon") {
    const { pieces, edges } = scene.shape as ReturnType<typeof ribbon>;
    return (
      <div className="gx-bg-float">
        <svg {...svg}>
          <defs><linearGradient id={`gx-bg-${id}`} gradientUnits="userSpaceOnUse" x1="0" x2={scene.w} y1="0" y2="0">{["accent", "blue", "violet", "accent"].map((c, i) => <stop key={i} offset={i / 3} style={{ stopColor: `rgb(var(--c-${c}))` }} />)}</linearGradient></defs>
          {pieces.map((p, i) => <path key={i} d={p.d} fill={`url(#gx-bg-${id})`} opacity={p.back ? 0.13 : 0.24} />)}
          {edges.map((d) => <path key={d} d={d} fill="none" stroke={`url(#gx-bg-${id})`} strokeWidth="1.4" opacity=".7" />)}
        </svg>
      </div>
    );
  }
  if (scene.kind === "dunes") return (scene.shape as string[]).map((d, i) => (
    <svg key={i} {...svg} style={nth(i)}>
      {/* three widening strokes are the soft shadow the sheet casts on the one behind it */}
      {[34, 20, 9].map((width) => <path key={width} d={d} className="gx-dune-shadow" strokeWidth={width} />)}
      <path d={d} className="gx-dune" />
    </svg>
  ));
  if (scene.kind === "prism") {
    const { pyramids, beam, rays } = scene.shape as ReturnType<typeof prism>;
    return <>
      {beam && <svg {...svg} className="gx-bg-layer gx-rays">
        <defs>{rays.flatMap((r, i) => HUES.map((hue, k) => (
          <radialGradient key={`${i}${k}`} id={`gx-ray-${id}-${i}-${k}`} gradientUnits="userSpaceOnUse" cx={r.x} cy={r.y} r={r.reach}>
            <stop offset=".05" stopOpacity=".6" style={{ stopColor: `hsl(${hue} var(--ray-s, 90%) 66%)` }} /><stop offset="1" stopOpacity={i === rays.length - 1 ? 0 : 0.28} style={{ stopColor: `hsl(${hue} var(--ray-s, 90%) 60%)` }} />
          </radialGradient>
        )))}</defs>
        <line className="gx-ray" style={nth(0, at(...beam.from))} x1={beam.from[0]} y1={beam.from[1]} x2={beam.to[0]} y2={beam.to[1]} />
        {rays.map((r, i) => <g key={i} className="gx-ray" style={nth(i + 1, at(r.x, r.y))}>{r.wedges.map((d, k) => <path key={k} d={d} fill={`url(#gx-ray-${id}-${i}-${k})`} />)}</g>)}
      </svg>}
      {pyramids.map((p, i) => (
        <svg key={i} {...svg} className="gx-bg-layer gx-pyramid" style={nth(i)}>
          <path d={p.back} className="gx-pyramid-back" /><path d={p.left} className="gx-pyramid-left" /><path d={p.right} className="gx-pyramid-right" />
        </svg>
      ))}
    </>;
  }
  const glow = scene.shape as ReturnType<typeof voidGlow>;
  return glow && <div className="gx-void-glow" style={{ left: `${glow.x}%`, top: `${glow.y}%`, width: `${glow.size}vmax`, ["--glow" as string]: `var(--c-${glow.color})` }} />;
}
