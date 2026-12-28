/**
 * Where the glass windows (lib/glass-shapes.ts, their own canvas in the page) and the particle scene behind the page
 * (components/ui/morphing-particle-scene.tsx) meet, so the particles can land exactly on the windows and hand over to them.
 */
export type GlassStage = {
  canvas: HTMLCanvasElement;
  /** each window right now: its middle and width in canvas pixels, `bob` pixels higher, and how it leans */
  windows: { x: number; y: number; size: number; bob: number; rx: number; ry: number }[];
  /** how solid each window is, 0 (still particles) to 1. The particle scene sets this; without it they stay at 1. */
  shown: number[];
  /**
   * Four numbers per particle that starts at `from`: a place on a window (xyz), then which window and the picture's colour there,
   * packed as window · 2²¹ + red · 2¹⁴ + green · 2⁷ + blue (0-127 each), since graphics cards limit how many attributes a point has.
   */
  scatter: (from: Float32Array) => Float32Array;
};
export const glassStage: Record<"services" | "sectors", GlassStage | null> = { services: null, sectors: null };
