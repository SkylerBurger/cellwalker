// Pure rules for holding Shift to lock movement to horizontal or vertical, in
// view space. No UI or store state.

import type { Point } from "@panelwalker/geometry";

/**
 * The direction Shift limits the next polygon point to. It is `undecided` until
 * the pointer moves away from the last point.
 */
export type LineLock = "x" | "y" | "undecided";

/** The direction in which `p` is further from `from`. */
export function lineTo(from: Point, p: Point): LineLock {
  return Math.abs(p[0] - from[0]) >= Math.abs(p[1] - from[1]) ? "x" : "y";
}

/** `p` moved onto the line through `from`; `from` itself while undecided. */
export function alignTo(from: Point, p: Point, line: LineLock): Point {
  if (line === "x") return [p[0], from[1]];
  if (line === "y") return [from[0], p[1]];
  return from;
}

/** A corner held in place while Shift is down during a drag. */
export interface CornerLock {
  /** Where the corner was when Shift went down. */
  readonly at: Point;
  /**
   * Where the pointer was at that moment, to measure its movement from. It can
   * be away from the corner, for example outside the view. The tools give it in
   * screen px, as panning moves the view under a still pointer.
   */
  readonly pointer: Point;
  /** The direction that may still move; null until a movement picks it. */
  readonly axis: "x" | "y" | null;
}

export const lockCorner = (at: Point, pointer: Point = at): CornerLock => ({
  at,
  pointer,
  axis: null,
});

/**
 * The lock after the pointer moves to `p`, in the same units as
 * `lock.pointer`, as is `threshold`. The first movement of at least
 * `threshold` picks the direction, which then stays for as long as the lock.
 */
export function moveLock(
  lock: CornerLock,
  p: Point,
  threshold: number,
): CornerLock {
  if (lock.axis) return lock;
  const dx = Math.abs(p[0] - lock.pointer[0]);
  const dy = Math.abs(p[1] - lock.pointer[1]);
  if (Math.max(dx, dy) < threshold) return lock;
  return { ...lock, axis: dx >= dy ? "x" : "y" };
}

/**
 * The lock of a vertex drag after the pointer went from `from` to `to`, with
 * Shift up or down. A new lock holds the vertex at `at`, where it is shown.
 * `from`, `to` and `threshold` are in screen px, `at` in view units.
 */
export function nextVertexLock(
  lock: CornerLock | null,
  shift: boolean,
  at: Point,
  from: Point,
  to: Point,
  threshold: number,
): CornerLock | null {
  if (!shift) return null;
  return moveLock(lock ?? lockCorner(at, from), to, threshold);
}

/** The dragged corner for a pointer at `p`; without a lock, `p` itself. */
export function lockedCorner(lock: CornerLock | null, p: Point): Point {
  if (!lock) return p;
  if (lock.axis === "x") return [p[0], lock.at[1]];
  if (lock.axis === "y") return [lock.at[0], p[1]];
  return lock.at;
}
