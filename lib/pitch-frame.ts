/**
 * The football pitch at the end of the opening of /operations: how the camera gets from the stars down to it, and where it stands in the window.
 * The scene (lib/desert-scene.ts) and the players on top of it (components/sections/sport-pitch.tsx) both read this, so that they agree.
 * Places on the ground are given in the units of the painting of the pitch, 1672 by 941.
 */

/** The outer edge of the pitch in its painting. */
export const PITCH = { left: 254, top: 157, right: 1402, bottom: 790 };
/**
 * The painting of the desert around it is larger: its size, and where the first painting begins in it. Past its edges the desert goes on in
 * equal pieces, of which exactly two by two fit into it.
 */
export const DAWN = { wide: 3264, tall: 1920, left: 796, top: 488 };
/** The part of the first painting that is kept in full detail: left, top, width, height. */
export const DETAIL = [224, 126, 1208, 696];
/** The length of the lens, in heights of the window. */
export const LENS = 1.1;

/** Where the horizon is while the camera looks at the stars: in heights of the window, from its top. */
const BELOW = 2;
const START = Math.atan((BELOW - .5) / LENS);

export function tilt(down: number) {
  const angle = START + (-Math.PI / 2 - START) * down, horizon = .5 + LENS * Math.tan(Math.max(angle, -1.4));
  /** How far the sky has moved up. */
  return { angle, horizon, risen: BELOW - horizon };
}

export type Frame = { x: number; y: number; unit: number; turned: boolean };

/**
 * Which point of the ground the middle of the window shows, and how many units of the ground one pixel is. In wide windows the pitch lies
 * next to the text; in upright ones it stands on end, and the attack goes up.
 */
export function pitchFrame(w: number, h: number, rtl: boolean): Frame {
  const long = PITCH.right - PITCH.left, short = PITCH.bottom - PITCH.top, midY = (PITCH.top + PITCH.bottom) / 2;
  if (w / h >= .9) {
    const wide = Math.max(long / .585, (short / .78) * (w / h)), unit = wide / w, aside = wide * .455;
    return { x: rtl ? PITCH.left + aside : PITCH.right - aside, y: midY - .015 * h * unit, unit, turned: false };
  }
  const unit = Math.max(long / (.475 * h), short / (.86 * w));
  return { x: (PITCH.left + PITCH.right) / 2 + .026 * h * unit, y: midY, unit, turned: true };
}

/** Where a point of the ground is in the window, in pixels. */
export const onScreen = (f: Frame, w: number, h: number, x: number, y: number): [number, number] =>
  f.turned ? [(y - f.y) / f.unit + w / 2, h / 2 - (x - f.x) / f.unit] : [(x - f.x) / f.unit + w / 2, (y - f.y) / f.unit + h / 2];
