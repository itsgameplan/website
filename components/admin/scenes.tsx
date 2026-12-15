import { useSyncExternalStore, type CSSProperties } from "react";
import type { Background } from "@/lib/admin-theme";
import { dunes, giza, H, light, lightPick, ribbon, voidGlow } from "@/lib/admin-scenes";

/**
 * The still backgrounds, drawn once as plain shapes (no filters) and then only moved, scaled or faded by the browser.
 * Entrances and exits are CSS transitions in app/admin/backgrounds.css; `--i` staggers the parts.
 */
export type Scene = { kind: Exclude<Background, "neon">; w: number; shape: ReturnType<typeof ribbon> | ReturnType<typeof dunes> | ReturnType<typeof lightPick> | ReturnType<typeof voidGlow> };
let lastPyramid: number | null = null;
const SHAPES = {
  ribbon, dunes, void: () => voidGlow(),
  prism: () => { const pick = lightPick(lastPyramid); lastPyramid = pick.target; return pick; },
};

/** The width of a drawing H high that fills this window. */
const sceneWidth = () => Math.round(H * Math.min(2.6, Math.max(0.42, window.innerWidth / window.innerHeight)));
const onResize = (changed: () => void) => { window.addEventListener("resize", changed); return () => window.removeEventListener("resize", changed); };
/** Follows the window, so the light keeps meeting its pyramid when the window changes size. */
const useSceneWidth = () => useSyncExternalStore(onResize, sceneWidth, () => 1600);
const drawing = (w: number) => ({ className: "gx-bg-layer", viewBox: `0 0 ${w} ${H}`, preserveAspectRatio: "xMidYMax slice", focusable: false }) as const;

/** A new random scene, as wide as this window is. */
export function makeScene(kind: Scene["kind"]): Scene {
  const w = sceneWidth();
  return { kind, w, shape: SHAPES[kind](w) };
}

const nth = (i: number, more?: CSSProperties) => ({ ["--i" as string]: i, ...more });
const at = (x: number, y: number): CSSProperties => ({ transformOrigin: `${x.toFixed(0)}px ${y.toFixed(0)}px` });
const HUES = [0, 28, 52, 130, 190, 225, 275];

export function SceneView({ id, scene }: { id: number; scene: Scene }) {
  const svg = drawing(scene.w);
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
  if (scene.kind === "prism") return <Light id={id} pick={scene.shape as ReturnType<typeof lightPick>} />;
  const glow = scene.shape as ReturnType<typeof voidGlow>;
  return glow && <div className="gx-void-glow" style={{ left: `${glow.x}%`, top: `${glow.y}%`, width: `${glow.size}vmax`, ["--glow" as string]: `var(--c-${glow.color})` }} />;
}

/** What changes on the prism background: the ray and its rainbow. */
function Light({ id, pick }: { id: number; pick: ReturnType<typeof lightPick> }) {
  const w = useSceneWidth(), { x, y, reach, from, wedges } = light(w, pick);
  return (
    <svg {...drawing(w)}>
      <defs>{HUES.map((hue, k) => (
        <radialGradient key={hue} id={`gx-ray-${id}-${k}`} gradientUnits="userSpaceOnUse" cx={x} cy={y} r={reach}>
          <stop offset=".05" stopOpacity=".6" style={{ stopColor: `hsl(${hue} var(--ray-s, 90%) 66%)` }} /><stop offset="1" stopOpacity="0" style={{ stopColor: `hsl(${hue} var(--ray-s, 90%) 60%)` }} />
        </radialGradient>
      ))}</defs>
      <line className="gx-ray" style={nth(0, at(...from))} x1={from[0]} y1={from[1]} x2={x} y2={y} />
      <g className="gx-ray" style={nth(1, at(x, y))}>{wedges.map((d, k) => <path key={k} d={d} fill={`url(#gx-ray-${id}-${k})`} />)}</g>
    </svg>
  );
}

/** What stays on the prism background from page to page: the pyramids and the stars. */
export function Giza({ leaving }: { leaving: boolean }) {
  const w = useSceneWidth(), { pyramids, stars } = giza(w), svg = drawing(w);
  return (
    <div className={`gx-scene gx-giza ${leaving ? "is-leaving" : ""}`}>
      {stars.map((layer, i) => <svg key={i} {...svg} className="gx-bg-layer gx-stars" style={nth(i)}>{layer.map((s) => <path key={s.size} d={s.d} strokeWidth={s.size} />)}</svg>)}
      {pyramids.map((p, i) => (
        <svg key={i} {...svg} className="gx-bg-layer gx-pyramid" style={nth(i)}>
          <path d={p.back} className="gx-pyramid-back" /><path d={p.left} className="gx-pyramid-left" /><path d={p.right} className="gx-pyramid-right" />
        </svg>
      ))}
    </div>
  );
}
