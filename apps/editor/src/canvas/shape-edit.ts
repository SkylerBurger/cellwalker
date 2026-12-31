// Pure geometry for drawing and editing shapes in view space: x in [0, W],
// y in [0, 1]. Used by the editor's drawing tools; no UI or store state.

import type { PolygonShape, RectShape, Shape } from "@panelwalker/format";
import {
  isSimplePolygon,
  polygonArea,
  polygonBounds,
  rectToPolygon,
  shapeBounds,
  type Point,
} from "@panelwalker/geometry";

export type RectHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const clampTo = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), max);

/** Clamps a point into the view `[0, W] x [0, 1]`. */
export function clampPoint(p: Point, W: number): Point {
  return [clampTo(p[0], 0, W), clampTo(p[1], 0, 1)];
}

/**
 * Rect spanned by two drag points (any direction), clamped to the view.
 * Null if either side is shorter than `minSize` (view units).
 */
export function rectFromDrag(
  a: Point,
  b: Point,
  W: number,
  minSize: number,
): RectShape | null {
  const [ax, ay] = clampPoint(a, W);
  const [bx, by] = clampPoint(b, W);
  const w = Math.abs(bx - ax);
  const h = Math.abs(by - ay);
  if (w < minSize || h < minSize) return null;
  return { type: "rect", x: Math.min(ax, bx), y: Math.min(ay, by), w, h };
}

/**
 * Translates a rect or polygon by `(dx, dy)`, with the delta clamped so the
 * bounds stay in the view. A shape already partly outside on an axis may move
 * back in but not further out. Other shapes are returned unchanged.
 */
export function moveShape(
  shape: Shape,
  dx: number,
  dy: number,
  W: number,
): Shape {
  if (shape.type !== "rect" && shape.type !== "polygon") return shape;
  const b = shapeBounds(shape, W);
  const ex = clampTo(dx, Math.min(0, -b.x), Math.max(0, W - (b.x + b.w)));
  const ey = clampTo(dy, Math.min(0, -b.y), Math.max(0, 1 - (b.y + b.h)));
  if (ex === 0 && ey === 0) return shape;
  if (shape.type === "rect") {
    const r = shape as RectShape;
    return { ...r, x: r.x + ex, y: r.y + ey };
  }
  const poly = shape as PolygonShape;
  return {
    ...poly,
    points: poly.points.map(([x, y]): [number, number] => [x + ex, y + ey]),
  };
}

/**
 * Moves the edge(s) owned by `handle` to the clamped point `p`. The opposite
 * edges stay fixed and an edge never gets closer than `minSize` to them. Each
 * dragged edge is then clamped into the view, so near a boundary a side can end
 * up shorter than `minSize`. If clamping would leave a side with no length (the
 * fixed edge is at or past the boundary, e.g. a loaded shape outside the
 * view), that dragged edge stays where it was.
 */
export function resizeRect(
  rect: RectShape,
  handle: RectHandle,
  p: Point,
  W: number,
  minSize: number,
): RectShape {
  const [px, py] = clampPoint(p, W);
  let left = rect.x;
  let right = rect.x + rect.w;
  let top = rect.y;
  let bottom = rect.y + rect.h;
  if (handle.includes("w")) left = Math.min(px, right - minSize);
  if (handle.includes("e")) right = Math.max(px, left + minSize);
  if (handle.includes("n")) top = Math.min(py, bottom - minSize);
  if (handle.includes("s")) bottom = Math.max(py, top + minSize);
  if (handle.includes("w")) {
    const l = clampTo(left, 0, W);
    left = l < right ? l : rect.x;
  }
  if (handle.includes("e")) {
    const e = clampTo(right, 0, W);
    right = e > left ? e : rect.x + rect.w;
  }
  if (handle.includes("n")) {
    const t = clampTo(top, 0, 1);
    top = t < bottom ? t : rect.y;
  }
  if (handle.includes("s")) {
    const b = clampTo(bottom, 0, 1);
    bottom = b > top ? b : rect.y + rect.h;
  }
  return { ...rect, x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * Moves one vertex to `target` (clamped to the view). If that would make the
 * polygon cross itself, the vertex stops at the farthest valid position on the
 * straight path from `from`: where it was, unless given. `from` must be a valid
 * position. A polygon that was already not simple is moved without checks.
 */
export function moveVertex(
  points: readonly Point[],
  index: number,
  target: Point,
  W: number,
  from: Point = points[index]!,
): Point[] {
  const to = clampPoint(target, W);
  const at = (t: number): Point => [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
  ];
  const withAt = (t: Point): Point[] =>
    points.map((q, i) => (i === index ? t : q));

  const result = withAt(to);
  if (!isSimplePolygon(points) || isSimplePolygon(result)) return result;

  const STEPS = 64;
  let hi = 1;
  let lo = 0;
  for (let k = 1; k <= STEPS; k++) {
    const t = k / STEPS;
    if (isSimplePolygon(withAt(at(t)))) {
      lo = t;
    } else {
      hi = t;
      break;
    }
  }
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (isSimplePolygon(withAt(at(mid)))) lo = mid;
    else hi = mid;
  }
  return withAt(at(lo));
}

/** Why a vertex can't be removed. */
export type VertexRefusal = "too-few" | "flat" | "crosses";

/**
 * A polygon with less area than this (view units, about a thousandth of a
 * screen pixel) is a line. Points on a slanted line rarely give exactly 0.
 */
const FLAT_AREA = 1e-9;

/**
 * Removes one vertex, or says why it can't be: a polygon keeps at least 3, and
 * joining the neighbors must not make it flat or cross itself. A polygon that
 * was already not simple skips those checks, so it can be repaired.
 */
export function removeVertex(
  points: readonly Point[],
  index: number,
): { points: Point[] } | { refused: VertexRefusal } {
  if (points.length <= 3) return { refused: "too-few" };
  const result = points.filter((_, i) => i !== index);
  if (isSimplePolygon(points)) {
    if (polygonArea(result) < FLAT_AREA) return { refused: "flat" };
    if (!isSimplePolygon(result)) return { refused: "crosses" };
  }
  return { points: result };
}

/** Adds a vertex at `p`, so that it becomes vertex `index`. */
export function insertVertex(
  points: readonly Point[],
  index: number,
  p: Point,
): Point[] {
  return [...points.slice(0, index), p, ...points.slice(index)];
}

/** A place on a polygon's outline where a vertex can be added. */
export interface OutlineSpot {
  /** The index the new vertex would get. */
  index: number;
  point: Point;
}

/**
 * The spot on the outline nearest to `p`, or null if it is farther than
 * `reach`, or if it or `p` is within `clear` of a vertex: there the vertex
 * itself is the target.
 */
export function nearestOnOutline(
  points: readonly Point[],
  p: Point,
  reach: number,
  clear: number,
): OutlineSpot | null {
  let best: OutlineSpot | null = null;
  let bestDistance = Infinity;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length2 = dx * dx + dy * dy;
    if (length2 === 0) return;
    const along = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2;
    const t = clampTo(along, 0, 1);
    const point: Point = [a[0] + dx * t, a[1] + dy * t];
    const distance = Math.hypot(p[0] - point[0], p[1] - point[1]);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { index: i + 1, point };
    }
  });
  const spot = best as OutlineSpot | null;
  if (!spot || bestDistance > reach) return null;
  const nearVertex = points.some((v) =>
    [p, spot.point].some((q) => Math.hypot(q[0] - v[0], q[1] - v[1]) <= clear),
  );
  return nearVertex ? null : spot;
}

function orient(a: Point, b: Point, c: Point): number {
  const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function inBox(a: Point, b: Point, c: Point): boolean {
  return (
    Math.min(a[0], b[0]) <= c[0] &&
    c[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= c[1] &&
    c[1] <= Math.max(a[1], b[1])
  );
}

/** Closed segments share a point; collinear overlaps and touching count. */
function segmentsMeet(a: Point, b: Point, c: Point, d: Point): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (
    (o1 === 0 && inBox(a, b, c)) ||
    (o2 === 0 && inBox(a, b, d)) ||
    (o3 === 0 && inBox(c, d, a)) ||
    (o4 === 0 && inBox(c, d, b))
  );
}

/** Two segments sharing endpoint `s` fold back over each other. */
function foldsBack(s: Point, a: Point, b: Point): boolean {
  return (
    orient(s, a, b) === 0 &&
    (a[0] - s[0]) * (b[0] - s[0]) + (a[1] - s[1]) * (b[1] - s[1]) > 0
  );
}

/**
 * Whether `p` can extend the open chain being drawn: not within `eps` of the
 * last point, and the new segment crosses no non-adjacent segment (and does not
 * fold back over the last one).
 */
export function canAddPoint(
  points: readonly Point[],
  p: Point,
  eps: number,
): boolean {
  const n = points.length;
  if (n === 0) return true;
  const last = points[n - 1]!;
  if (Math.hypot(p[0] - last[0], p[1] - last[1]) <= eps) return false;
  if (n >= 2 && foldsBack(last, points[n - 2]!, p)) return false;
  for (let i = 0; i < n - 2; i++) {
    if (segmentsMeet(last, p, points[i]!, points[i + 1]!)) return false;
  }
  return true;
}

/** Whether the chain can be closed into a valid simple polygon. */
export function canClose(points: readonly Point[], eps: number): boolean {
  const n = points.length;
  if (n < 3) return false;
  const last = points[n - 1]!;
  const first = points[0]!;
  // Skip the segments that share an endpoint with the closing segment.
  for (let i = 1; i < n - 2; i++) {
    if (segmentsMeet(last, first, points[i]!, points[i + 1]!)) return false;
  }
  return isSimplePolygon(points) && polygonArea(points) > eps * eps;
}

/**
 * The box as a polygon with the same corners, in `rectToPolygon`'s order.
 * Fields the format doesn't know are kept.
 */
export function polygonFromRect(rect: RectShape): PolygonShape {
  const { x, y, w, h, ...rest } = rect;
  return {
    ...rest,
    type: "polygon",
    points: rectToPolygon({ x, y, w, h }) as PolygonShape["points"],
  };
}

/**
 * Recomputes a stored `bounds` on a rect or polygon. Shapes without `bounds`
 * (and other shape types) are returned as the same reference.
 */
export function withFreshBounds(shape: Shape): Shape {
  if (shape.type !== "rect" && shape.type !== "polygon") return shape;
  if (!("bounds" in shape) || shape.bounds === undefined) return shape;
  const bounds =
    shape.type === "polygon"
      ? polygonBounds((shape as PolygonShape).points)
      : shapeBounds(shape, 0);
  return { ...shape, bounds };
}
