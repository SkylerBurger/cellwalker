// Pure rule for panning while the pointer is at or past the canvas's edge. No
// UI or store state. Points are in screen px from the canvas's top-left corner.

import { clamp, type Point, type Viewport } from "@panelwalker/geometry";

/** Speed when the pointer touches the edge, px per second. */
export const EDGE_PAN_MIN_SPEED = 100;
/** Speed at `EDGE_PAN_RAMP_PX` past the edge, and further out. */
export const EDGE_PAN_MAX_SPEED = 800;
/** How far past the edge the speed keeps rising. */
export const EDGE_PAN_RAMP_PX = 150;
/** Speed after panning one way for `EDGE_PAN_HELD_MS`, however far past. */
export const EDGE_PAN_HELD_SPEED = 500;
export const EDGE_PAN_HELD_MS = 1000;
/**
 * How close to the edge the pointer touches it, CSS px. Where the canvas ends at
 * the edge of the monitor, the pointer stops on the last physical pixel, which
 * is more than one CSS px wide while the browser is zoomed out. The rest allows
 * for rounding.
 */
export const edgeTouchPx = (devicePixelRatio: number): number =>
  Math.max(1, 1 / devicePixelRatio) + 0.1;

/** From the slowest speed to `max`, as `t` goes from 0 to 1. */
const ramp = (t: number, max: number) =>
  EDGE_PAN_MIN_SPEED + clamp(t, 0, 1) * (max - EDGE_PAN_MIN_SPEED);

/** Speed for a pointer `past` px beyond an edge (negative: inside it). */
function speedPast(past: number, held: number, touch: number): number {
  if (past < -touch) return 0;
  return Math.max(
    ramp(past / EDGE_PAN_RAMP_PX, EDGE_PAN_MAX_SPEED),
    ramp(held / EDGE_PAN_HELD_MS, EDGE_PAN_HELD_SPEED),
  );
}

/**
 * How fast the content moves for a pointer at `screen`, in px per second along
 * x and y. Past the right edge the content moves left, so x is negative.
 *
 * It rises with the distance past the edge, and with `held`, how long each axis
 * has been panning in ms. The pointer can't go past an edge where the monitor
 * ends, so there only `held` can speed it up. The faster of the two counts.
 * `touch` is the `edgeTouchPx` of the screen.
 */
export function edgePanVelocity(
  screen: Point,
  viewport: Viewport,
  held: Point = [0, 0],
  touch: number = edgeTouchPx(1),
): Point {
  if (viewport.width <= 0 || viewport.height <= 0) return [0, 0];
  const axis = (at: number, extent: number, held: number) =>
    speedPast(-at, held, touch) - speedPast(at - extent, held, touch);
  return [
    axis(screen[0], viewport.width, held[0]),
    axis(screen[1], viewport.height, held[1]),
  ];
}
