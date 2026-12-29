/**
 * Where the 3D objects (lib/glass-shapes.ts, their own canvas in the page) meet what decides when they show: the scene behind the page
 * (components/ui/home-scene.tsx, lib/tunnel.ts) for the services, the section itself for the sectors.
 */
export type GlassStage = {
  /** each object right now: its middle and width in canvas pixels */
  windows: { x: number; y: number; size: number }[];
  /** how much of each object shows, 0 to 1 */
  shown: number[];
  /** For the services: how near their room is (1: there, smaller while the camera comes closer) and the height its lines run to, in pixels. */
  near: number;
  level: number;
};
export const glassStage: Record<"services" | "sectors", GlassStage | null> = { services: null, sectors: null };

/** The plinth under each service, in widths of the object: its foot below the object's middle, and its own width. */
export const PLINTH = { top: .47, foot: .565, wide: .86 };
