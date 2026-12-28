// Pure rule for panning while the pointer is at or past the canvas's edge. No
// UI or store state. Points are in screen px from the canvas's top-left corner.

import type { Point, Viewport } from "@cellwalker/geometry";

/** Speed when the pointer touches the edge, px per second. */
export const EDGE_PAN_MIN_SPEED = 100;
/** Speed at `EDGE_PAN_RAMP_PX` past the edge, and further out. */
export const EDGE_PAN_MAX_SPEED = 800;
/** How far past the edge the speed keeps rising. */
export const EDGE_PAN_RAMP_PX = 150;
/**
 * The pointer touches the edge this close to it. Where the canvas ends at the
 * edge of the monitor, the pointer can't go past, or even quite reach it.
 */
export const EDGE_TOUCH_PX = 1;

/** Speed for a pointer `past` px beyond an edge (negative: inside it). */
function speedPast(past: number): number {
  if (past < -EDGE_TOUCH_PX) return 0;
  const t = Math.min(Math.max(past, 0) / EDGE_PAN_RAMP_PX, 1);
  return EDGE_PAN_MIN_SPEED + t * (EDGE_PAN_MAX_SPEED - EDGE_PAN_MIN_SPEED);
}

/**
 * How fast the content moves for a pointer at `screen`, in px per second along
 * x and y. Past the right edge the content moves left, so x is negative.
 */
export function edgePanVelocity(screen: Point, viewport: Viewport): Point {
  if (viewport.width <= 0 || viewport.height <= 0) return [0, 0];
  const axis = (at: number, extent: number) =>
    speedPast(-at) - speedPast(at - extent);
  return [axis(screen[0], viewport.width), axis(screen[1], viewport.height)];
}
