// Where a cell's number badge is anchored on its outline.

import type { Outline } from "./outline.js";

/** Badge geometry in screen pixels, so it keeps its size at any zoom. */
export const BADGE_INSET_PX = 4;
export const BADGE_RADIUS_PX = 9;
/** The square a badge occupies from its anchor: inset plus the circle. */
export const BADGE_SIZE_PX = BADGE_INSET_PX + 2 * BADGE_RADIUS_PX;

export interface BadgeSlot {
  cell: number;
  /** Preferred position (see `badgeAnchor`), in view units. */
  anchor: readonly [number, number];
  /** Screen-pixel size of the badge's footprint. */
  width: number;
  height: number;
}

/**
 * The top-left corner of an outline's bounding box, in view units. Rects give
 * x,y directly; polygons take the smallest x and y of their points, parsed
 * from the already-validated `points` string, which keeps `Outline` as is.
 * The inset from this corner is applied in screen pixels when drawing.
 */
export function badgeAnchor(outline: Outline): [number, number] {
  if (outline.kind === "rect") return [outline.x, outline.y];
  let minX = Infinity;
  let minY = Infinity;
  for (const pair of outline.points.split(" ")) {
    const [x, y] = pair.split(",").map(Number) as [number, number];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
  }
  return [minX, minY];
}

/**
 * Positions badges so none overlap on screen (CW-43). Slots are laid out in
 * the given (cell index) order, so the result is deterministic: each badge
 * starts at its anchor and, while it intersects an already placed badge,
 * slides right to that badge's right edge. It only moves right, so it
 * terminates. Boxes that merely touch don't overlap. Sizes are in screen
 * pixels and converted to view units with `zoom`. Returns cell -> position.
 */
export function layoutBadges(
  slots: readonly BadgeSlot[],
  zoom: number,
): Map<number, [number, number]> {
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const out = new Map<number, [number, number]>();
  for (const slot of slots) {
    const w = slot.width / zoom;
    const h = slot.height / zoom;
    const [, y] = slot.anchor;
    let x = slot.anchor[0];
    let moved = true;
    while (moved) {
      moved = false;
      for (const p of placed) {
        if (x < p.x + p.w && p.x < x + w && y < p.y + p.h && p.y < y + h) {
          x = p.x + p.w;
          moved = true;
        }
      }
    }
    placed.push({ x, y, w, h });
    out.set(slot.cell, [x, y]);
  }
  return out;
}
