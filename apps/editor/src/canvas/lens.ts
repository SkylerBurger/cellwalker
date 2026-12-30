// Pure rule for the magnifier shown while a polygon vertex is placed or moved:
// where it sits and what it shows. No UI or store state. Screen points are in
// px from the canvas's top-left corner.

import {
  clamp,
  type Camera,
  type Point,
  type Viewport,
} from "@cellwalker/geometry";
import { MAX_ZOOM_RATIO } from "./camera.js";

/** The lens's diameter, screen px. */
export const LENS_PX = 140;
/** From the pointer to the nearest point of the lens, screen px. */
export const LENS_GAP_PX = 24;
/**
 * The lens's zoom, as a multiple of the fit zoom: the author picks it in
 * Preferences. The higher it is, the more the picture moves with the pointer.
 */
export const LENS_ZOOM_RATIO = { min: 2, max: MAX_ZOOM_RATIO, default: 10 };

/** How far the lens's center is from the pointer along x and along y. */
const OFFSET_PX = (LENS_PX / 2 + LENS_GAP_PX) / Math.SQRT2;

export interface Lens {
  /** The top-left corner of the lens's box, screen px. */
  left: number;
  top: number;
  /** What it shows, for a viewport of `LENS_PX` by `LENS_PX`. */
  camera: Camera;
}

export interface LensInput {
  pointer: Point;
  /** Where the vertex will land, in view units: not always at the pointer. */
  landing: Point;
  viewport: Viewport;
  /** The canvas's zoom now. */
  zoom: number;
  /** The zoom that fits the view. */
  fitZoom: number;
  /** The lens's zoom, as a multiple of `fitZoom`. */
  zoomRatio: number;
}

/**
 * The lens's start along one axis: on the `side` of the pointer given (1 is
 * right or down), or on the other side where it would be cut off. With room on
 * neither side it is moved in to stay whole, on a small canvas even over the
 * pointer.
 */
function start(at: number, side: 1 | -1, extent: number): number {
  const on = (s: number) => at + s * OFFSET_PX - LENS_PX / 2;
  const fits = (v: number) => v >= 0 && v + LENS_PX <= extent;
  const other = on(-side);
  return fits(on(side)) || !fits(other)
    ? clamp(on(side), 0, extent - LENS_PX)
    : other;
}

/**
 * The magnifier for a pointer, or null when there is none: the pointer is off
 * the canvas, the canvas is already zoomed in as far as the lens, or it is
 * smaller than the lens. It sits up and to the right of the pointer where there is room.
 */
export function lensAt({
  pointer: [x, y],
  landing,
  viewport: { width, height },
  zoom,
  fitZoom,
  zoomRatio,
}: LensInput): Lens | null {
  if (x < 0 || y < 0 || x > width || y > height) return null;
  if (width < LENS_PX || height < LENS_PX) return null;
  const lensZoom = fitZoom * zoomRatio;
  // Zooming in by steps can stop a rounding error short of it.
  if (zoom >= lensZoom * (1 - 1e-6)) return null;
  return {
    left: start(x, 1, width),
    top: start(y, -1, height),
    camera: { center: landing, zoom: lensZoom },
  };
}
