// Pure rules for drawing a polygon one click at a time, in view space. No UI
// or store state.

import type { PolygonShape } from "@panelwalker/format";
import type { Point } from "@panelwalker/geometry";
import { alignTo, type LineLock } from "./axis-lock.js";
import { canAddPoint, canClose, clampPoint } from "./shape-edit.js";

/** How close (screen pixels) a click must be to the first point to close. */
export const CLOSE_PX = 10;

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Whether `p` is a close target: 3+ points and `p` within `closeDist` of the first. */
export function nearFirst(
  points: readonly Point[],
  p: Point,
  closeDist: number,
): boolean {
  return points.length >= 3 && dist(points[0]!, p) <= closeDist;
}

/** The finished polygon, or null if the points cannot be closed yet. */
export function closedPolygon(
  points: readonly Point[],
  eps: number,
): PolygonShape | null {
  if (!canClose(points, eps)) return null;
  return {
    type: "polygon",
    points: points.map(([x, y]): [number, number] => [x, y]),
  };
}

/** Where the next point goes: `p`, lined up with the last point if there is a `lock`, in the view. */
function nextPoint(
  points: readonly Point[],
  p: Point,
  W: number,
  lock: LineLock | null,
): Point {
  const last = points[points.length - 1];
  return clampPoint(lock && last ? alignTo(last, p, lock) : p, W);
}

export type PolygonClick =
  | { kind: "add"; points: Point[] }
  | { kind: "close"; shape: PolygonShape }
  | { kind: "ignore" };

/**
 * What a click at `p` does to the points placed so far. With `lock` (Shift) an
 * added point is level with or directly above or below the last one; a click
 * on the first point still closes.
 */
export function polygonClick(
  points: readonly Point[],
  p: Point,
  W: number,
  closeDist: number,
  eps: number,
  lock: LineLock | null = null,
): PolygonClick {
  if (nearFirst(points, p, closeDist)) {
    const shape = closedPolygon(points, eps);
    return shape ? { kind: "close", shape } : { kind: "ignore" };
  }
  const q = nextPoint(points, p, W, lock);
  return canAddPoint(points, q, eps)
    ? { kind: "add", points: [...points, q] }
    : { kind: "ignore" };
}

export interface RubberBand {
  /** Where the band ends: the hover point, or the first point when closing. */
  to: Point;
  /** Whether a click here would be accepted. */
  valid: boolean;
  /** Whether the band snaps to the first point (a click would close). */
  closing: boolean;
}

/** The preview segment from the last point to `hover`, or null with no points. */
export function rubberBand(
  points: readonly Point[],
  hover: Point,
  W: number,
  closeDist: number,
  eps: number,
  lock: LineLock | null = null,
): RubberBand | null {
  if (points.length === 0) return null;
  if (nearFirst(points, hover, closeDist)) {
    return { to: points[0]!, valid: canClose(points, eps), closing: true };
  }
  const to = nextPoint(points, hover, W, lock);
  return { to, valid: canAddPoint(points, to, eps), closing: false };
}
