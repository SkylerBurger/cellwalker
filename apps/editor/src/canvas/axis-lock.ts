// Pure rules for holding Shift to lock movement to horizontal or vertical, in
// view space. No UI or store state.

import type { Point } from "@cellwalker/geometry";

/** `p` moved onto the horizontal or vertical line through `from`, whichever it is further along. */
export function alignTo(from: Point, p: Point): Point {
  return Math.abs(p[0] - from[0]) >= Math.abs(p[1] - from[1])
    ? [p[0], from[1]]
    : [from[0], p[1]];
}
